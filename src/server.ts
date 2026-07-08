/**
 * Phase 2 web chat server (docs/05-interface.md, minimal MVP form).
 *
 * POST /api/chat  { message, sessionId? }  → Server-Sent Events stream:
 *   {type:"session", sessionId}                    once, when the session is known
 *   {type:"activity", kind, label}                 tool calls / agent delegations
 *   {type:"answer_chunk", text, agent}             assistant text as it completes
 *   {type:"done", result, sessionId, costUsd, durationMs}
 *   {type:"error", message}
 */
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { askSwarm } from './orchestrator.js';
import { auditWrite } from './audit.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json());
app.use(express.static(path.resolve(__dirname, '../web')));

const AGENT_LABELS: Record<string, string> = {
  sales: 'Sales Agent',
  accounting: 'Accounting Agent',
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

  const q = askSwarm(message, { resumeSessionId: sessionId });
  req.on('close', () => {
    q.interrupt().catch(() => {});
  });

  try {
    for await (const msg of q) {
      if (msg.type === 'system' && msg.subtype === 'init') {
        send({ type: 'session', sessionId: msg.session_id });
      } else if (msg.type === 'assistant') {
        const agent = (msg as { subagent_type?: string }).subagent_type;
        for (const block of msg.message.content) {
          if (block.type === 'tool_use') {
            send({ type: 'activity', kind: 'tool', label: toolLabel(block.name, block.input) });
          } else if (block.type === 'text' && block.text.trim()) {
            // Subagent text stays in the activity feed; orchestrator text is the answer.
            if (msg.parent_tool_use_id) {
              send({ type: 'activity', kind: 'agent_note', label: `${AGENT_LABELS[agent ?? ''] ?? 'Specialist'} reported back`, });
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
    res.end();
  }
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, phase: 2, agents: ['chief-of-staff', 'sales', 'accounting'] });
});

const PORT = Number(process.env.PORT ?? 3141);
app.listen(PORT, () => {
  console.log(`agnt_teams chat running at http://localhost:${PORT}`);
});
