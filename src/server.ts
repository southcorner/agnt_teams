/**
 * Phase 3 web chat server (docs/05-interface.md, minimal MVP form).
 *
 * POST /api/chat  { message, sessionId? }  → Server-Sent Events stream:
 *   {type:"session", sessionId}
 *   {type:"activity", kind, label}                 tool calls / delegations
 *   {type:"approval_request", id, tool, input}     write action awaiting the human
 *   {type:"approval_resolved", id, decision}
 *   {type:"answer_chunk", text}
 *   {type:"done", result, sessionId, costUsd, durationMs}
 *   {type:"error", message}
 *
 * POST /api/approvals/:id  { decision: "approve"|"reject", reason? }
 * GET  /api/approvals      → pending approval cards
 */
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { askSwarm } from './orchestrator.js';
import { auditWrite } from './audit.js';
import { makeApprovalGate, resolveApproval, listPendingApprovals, listPolicyRules, removePolicyRule } from './approvals.js';
import { readEvents } from './events.js';
import { startScheduler, runBriefing, runScan, latestBriefing, JOBS } from './scheduler.js';
import { connectorsView, updateConnector, CONNECTOR_DEFS, getSettings, setJobEnabled } from './registry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json());
app.use(express.static(path.resolve(__dirname, '../web')));

const AGENT_LABELS: Record<string, string> = {
  sales: 'Sales Agent',
  accounting: 'Accounting Agent',
  marketing: 'Marketing Agent',
  ecommerce: 'Ecommerce Agent',
  support: 'Support Agent',
  finops: 'Fin-Ops Agent',
};

function toolLabel(name: string, input: unknown): string {
  if (name === 'Task' || name === 'Agent') {
    const t = input as { subagent_type?: string; description?: string };
    const agent = AGENT_LABELS[t.subagent_type ?? ''] ?? t.subagent_type ?? 'specialist';
    return `Delegating to ${agent}${t.description ? ` — ${t.description}` : ''}`;
  }
  const m = name.match(/^mcp__([^_]+(?:-[^_]+)*)__(.+)$/);
  if (m) return `Querying ${m[1]} → ${m[2]}`;
  return `Using ${name}`;
}

/** Map of approval id → the SSE `send` function of the chat stream that raised it. */
const approvalStreams = new Map<string, (data: unknown) => void>();

app.post('/api/chat', async (req, res) => {
  const { message, sessionId } = req.body as { message?: string; sessionId?: string };
  if (!message || typeof message !== 'string') {
    res.status(400).json({ error: 'message (string) is required' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  const send = (data: unknown) => res.write(`data: ${JSON.stringify(data)}\n\n`);

  auditWrite({ event: 'UserQuestion', message, resumed_session: sessionId ?? null });

  const raisedApprovals: string[] = [];
  const gate = makeApprovalGate((card) => {
    approvalStreams.set(card.id, send);
    raisedApprovals.push(card.id);
    send({ type: 'approval_request', id: card.id, tool: card.tool, input: card.input });
  });

  const q = askSwarm(message, { resumeSessionId: sessionId, canUseTool: gate });
  req.on('close', () => {
    // Client stopped the run: kill the query and auto-reject any approvals it raised.
    q.interrupt().catch(() => {});
    for (const id of raisedApprovals) {
      resolveApproval(id, 'reject', 'run stopped by user');
      approvalStreams.delete(id);
    }
    auditWrite({ event: 'RunStopped', resumed_session: sessionId ?? null });
  });

  try {
    for await (const msg of q) {
      if (msg.type === 'system' && msg.subtype === 'init') {
        send({ type: 'session', sessionId: msg.session_id });
      } else if (msg.type === 'assistant') {
        for (const block of msg.message.content) {
          if (block.type === 'tool_use') {
            send({ type: 'activity', kind: 'tool', label: toolLabel(block.name, block.input) });
          } else if (block.type === 'text' && block.text.trim()) {
            if (msg.parent_tool_use_id) {
              const agent = (msg as { subagent_type?: string }).subagent_type;
              send({ type: 'activity', kind: 'agent_note', label: `${AGENT_LABELS[agent ?? ''] ?? 'Specialist'} reported back` });
            } else {
              send({ type: 'answer_chunk', text: block.text });
            }
          }
        }
      } else if (msg.type === 'result') {
        const ok = msg.subtype === 'success';
        send({
          type: 'done',
          result: ok ? (msg as { result: string }).result : `The request ended with an error (${msg.subtype}).`,
          sessionId: msg.session_id,
          costUsd: msg.total_cost_usd,
          durationMs: msg.duration_ms,
          isError: !ok,
        });
      }
    }
  } catch (err) {
    send({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  } finally {
    for (const id of raisedApprovals) approvalStreams.delete(id);
    res.end();
  }
});

app.post('/api/approvals/:id', (req, res) => {
  const { decision, reason } = req.body as { decision?: string; reason?: string };
  if (decision !== 'approve' && decision !== 'reject' && decision !== 'always') {
    res.status(400).json({ error: 'decision must be "approve", "reject", or "always"' });
    return;
  }
  const id = req.params.id;
  const ok = resolveApproval(id, decision as 'approve' | 'reject' | 'always', reason);
  if (ok) {
    const send = approvalStreams.get(id);
    send?.({ type: 'approval_resolved', id, decision });
    approvalStreams.delete(id);
  }
  res.status(ok ? 200 : 404).json(ok ? { ok: true, decision } : { error: 'unknown or already-resolved approval id' });
});

app.get('/api/approvals', (_req, res) => {
  res.json({ pending: listPendingApprovals() });
});

app.get('/api/events', (req, res) => {
  res.json({ events: readEvents({ limit: Number(req.query.limit ?? 30) }) });
});

app.get('/api/alerts', (req, res) => {
  res.json({ alerts: readEvents({ type: 'alert', limit: Number(req.query.limit ?? 15) }) });
});

// ---------- proactive layer ----------
app.get('/api/briefing/latest', (_req, res) => {
  const b = latestBriefing();
  res.json(b ?? { none: true });
});

let briefingRunning = false;
app.post('/api/briefing/run', async (_req, res) => {
  if (briefingRunning) { res.status(409).json({ error: 'briefing already running' }); return; }
  briefingRunning = true;
  try {
    const b = await runBriefing();
    res.json(b);
  } catch (err) {
    res.status(500).json({ error: String(err) });
  } finally {
    briefingRunning = false;
  }
});

app.post('/api/scans/:job/run', async (req, res) => {
  const job = req.params.job as keyof typeof JOBS;
  if (!JOBS[job]) { res.status(404).json({ error: `unknown scan; valid: ${Object.keys(JOBS).join(', ')}` }); return; }
  try {
    res.json({ summary: await runScan(job) });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

// ---------- connector settings ----------
app.get('/api/connectors', (_req, res) => {
  res.json({ connectors: connectorsView() });
});

app.put('/api/connectors/:id', (req, res) => {
  const { enabled, mode, credentials } = req.body as { enabled?: boolean; mode?: 'mock' | 'live'; credentials?: Record<string, string> };
  // drop masked placeholders so saving the form never overwrites real secrets
  const cleaned = Object.fromEntries(Object.entries(credentials ?? {}).filter(([, v]) => v !== '•set•'));
  const next = updateConnector(req.params.id, { enabled, mode, credentials: cleaned });
  if (!next) { res.status(404).json({ error: 'unknown connector' }); return; }
  res.json({ ok: true });
});

app.post('/api/connectors/:id/test', (req, res) => {
  const def = CONNECTOR_DEFS.find((d) => d.id === req.params.id);
  if (!def) { res.status(404).json({ error: 'unknown connector' }); return; }
  const st = getSettings().connectors[def.id];
  if (st.mode === 'mock') {
    res.json({ ok: true, message: 'Mock mode — fixture data serves this connector; no external call made.' });
    return;
  }
  const missing = def.credentialFields.filter((f) => !st.credentials[f.key]).map((f) => f.label);
  if (missing.length) {
    res.json({ ok: false, message: `Missing credentials: ${missing.join(', ')}` });
  } else {
    res.json({ ok: false, message: 'Credentials stored. Live API client for this connector ships with the real-connector milestone — until then it keeps serving mock data.' });
  }
});

app.get('/api/jobs', (_req, res) => {
  const s = getSettings();
  res.json({
    jobs: Object.entries({ daily_briefing: '30 6 * * *', ...Object.fromEntries(Object.entries(JOBS).map(([k, v]) => [k, v.schedule])) })
      .map(([name, schedule]) => ({ name, schedule, enabled: s.jobs[name] ?? true })),
  });
});

app.patch('/api/jobs/:name', (req, res) => {
  const { enabled } = req.body as { enabled?: boolean };
  if (typeof enabled !== 'boolean') { res.status(400).json({ error: 'enabled (boolean) required' }); return; }
  const ok = setJobEnabled(req.params.name, enabled);
  res.status(ok ? 200 : 404).json(ok ? { ok: true } : { error: 'unknown job' });
});

// ---------- policy (always-allow) admin ----------
app.get('/api/policies', (_req, res) => {
  res.json({ rules: listPolicyRules() });
});
app.delete('/api/policies/:tool', (req, res) => {
  const ok = removePolicyRule(req.params.tool);
  res.status(ok ? 200 : 404).json(ok ? { ok: true } : { error: 'no such rule' });
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, phase: 5, agents: ['chief-of-staff', 'sales', 'accounting', 'marketing', 'ecommerce', 'support', 'finops'] });
});

const PORT = Number(process.env.PORT ?? 3141);
app.listen(PORT, () => {
  console.log(`Cabinet chat running at http://localhost:${PORT}`);
  startScheduler();
});
