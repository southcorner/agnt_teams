/**
 * Proactive layer (docs/08-roadmap.md Phase 5): scheduled headless runs.
 *
 * Every job runs through the same orchestrator and agents as interactive
 * chat, but with the read-only gate — a scheduled run can observe and
 * publish alerts; it can never execute a write action.
 *
 * Jobs (server-local time):
 *   06:30 daily  — executive briefing (alert triage + KPIs + needs-you list)
 *   every 4h     — stock scan (stockout risk / overstock)
 *   07:00 daily  — spend & compliance scan
 *   hourly       — operations scan (fulfilment SLA + ticket SLA/spikes)
 *
 * Disable with DISABLE_SCHEDULER=1 (e.g. for tests).
 */
import cron from 'node-cron';
import fs from 'node:fs';
import path from 'node:path';
import { askSwarm } from './orchestrator.js';
import { readOnlyGate } from './approvals.js';
import { auditWrite } from './audit.js';
import { jobEnabled } from './registry.js';

const BRIEFING_DIR = path.resolve(process.cwd(), 'data', 'briefings');

export interface Briefing {
  date: string;
  generatedAt: string;
  markdown: string;
}

export function latestBriefing(): Briefing | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(BRIEFING_DIR, 'latest.json'), 'utf8')) as Briefing;
  } catch {
    return null;
  }
}

function saveBriefing(markdown: string): Briefing {
  const b: Briefing = { date: new Date().toISOString().slice(0, 10), generatedAt: new Date().toISOString(), markdown };
  fs.mkdirSync(BRIEFING_DIR, { recursive: true });
  fs.writeFileSync(path.join(BRIEFING_DIR, `${b.date}.json`), JSON.stringify(b, null, 2));
  fs.writeFileSync(path.join(BRIEFING_DIR, 'latest.json'), JSON.stringify(b, null, 2));
  return b;
}

/** Run a headless prompt through the swarm with the read-only gate. Returns the final answer. */
async function headlessRun(job: string, prompt: string): Promise<string> {
  auditWrite({ event: 'ScheduledRunStart', job });
  const started = Date.now();
  try {
    const q = askSwarm(prompt, { canUseTool: readOnlyGate });
    let result = '';
    for await (const msg of q) {
      if (msg.type === 'result' && msg.subtype === 'success') result = msg.result;
    }
    auditWrite({ event: 'ScheduledRunEnd', job, ok: true, duration_ms: Date.now() - started });
    return result;
  } catch (err) {
    auditWrite({ event: 'ScheduledRunEnd', job, ok: false, error: String(err), duration_ms: Date.now() - started });
    throw err;
  }
}

const SCAN_RULES = `You are running a SCHEDULED READ-ONLY SCAN (no human is watching; write actions are blocked).
For each genuine, data-backed finding, call publish_alert with severity/agent/title/detail citing the triggering numbers.
Publish NOTHING if the data doesn't support an alert — silence is the correct output for a healthy scan.
Do not repeat an alert that is already in the recent alert feed (check get_recent_events type "alert" first).
Finish with a one-line summary of what you scanned and how many alerts you published.`;

export const JOBS: Record<string, { schedule: string; prompt: string }> = {
  stock_scan: {
    schedule: '0 */4 * * *',
    prompt: `${SCAN_RULES}\n\nScan task: delegate to the sales agent to check stock_status. Alert on: any SKU whose days of cover is below its supplier lead time (severity: critical if cover < half the lead time), and overstock above 120 days cover (severity: info).`,
  },
  spend_compliance_scan: {
    schedule: '0 7 * * *',
    prompt: `${SCAN_RULES}\n\nScan task: delegate in parallel to (a) the accounting agent — check AR aging (alert if any bucket over 60 days is material) and cash position (alert if runway under 6 months); (b) the finops agent — check the compliance calendar (alert on filings due within 7 days not "ready") and contract register (alert on open decision windows for auto-renewing contracts); (c) the marketing agent — check ad account_balances on every platform (alert when days of spend left < 5, CRITICAL when < 2 — campaigns pause at zero balance; include the platform, balance, daily spend and days left); (d) the ecommerce agent — check upcoming_platform_payments (alert on any charge due within 7 days, with amount and payment method; escalate anything with a failure risk like an expiring card).`,
  },
  ops_scan: {
    schedule: '0 * * * *',
    prompt: `${SCAN_RULES}\n\nScan task: delegate in parallel to (a) the ecommerce agent — fulfilment queue SLA breaches (alert if any order pending beyond 2 days; severity warning, critical if more than 10); (b) the support agent — ticket_stats: unanswered open tickets, first-response SLA below 80%, and any theme spike (spike on a specific SKU is always at least warning).`,
  },
};

export const BRIEFING_PROMPT = `Compile the CEO's DAILY EXECUTIVE BRIEFING for Southcorner Trading Co. This is a scheduled read-only run.

Structure (keep the whole thing scannable in under a minute):
1. **Headline** — one sentence: the single most important thing today.
2. **Yesterday** — sales (revenue, orders, notable movers) via the sales agent; cash position via the accounting agent.
3. **Alert triage** — read the alert feed (get_recent_events type "alert") and recent events; dedupe and bundle related alerts, severity-rank them, drop stale ones. Summarize as at most 5 items.
4. **Needs your decision** — anything requiring the CEO: approvals waiting, critical alerts, deadlines inside 7 days (finops agent).
5. **Watching** — 2-3 lower-priority trends worth tracking.

Delegate to the agents you need IN PARALLEL. Every number cited. If a section has nothing to report, one line saying so.`;

export async function runBriefing(): Promise<Briefing> {
  const md = await headlessRun('daily_briefing', BRIEFING_PROMPT);
  return saveBriefing(md);
}

export async function runScan(job: keyof typeof JOBS): Promise<string> {
  return headlessRun(job, JOBS[job].prompt);
}

export function startScheduler(): void {
  if (process.env.DISABLE_SCHEDULER === '1') {
    console.log('Scheduler disabled (DISABLE_SCHEDULER=1)');
    return;
  }
  // enabled-flags are checked at fire time, so Settings toggles apply live
  cron.schedule('30 6 * * *', () => {
    if (!jobEnabled('daily_briefing')) return;
    runBriefing().catch((e) => console.error('briefing failed:', e));
  });
  for (const [name, job] of Object.entries(JOBS)) {
    cron.schedule(job.schedule, () => {
      if (!jobEnabled(name)) return;
      runScan(name).catch((e) => console.error(`${name} failed:`, e));
    });
  }
  console.log(`Scheduler active: daily briefing 06:30 + ${Object.keys(JOBS).join(', ')}`);
}
