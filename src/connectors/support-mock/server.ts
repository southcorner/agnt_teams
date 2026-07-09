/**
 * Mock support-desk connector — implements the `support-desk` capability
 * (docs/06-integrations.md). Ticket replies are WRITE actions (approval-gated).
 *
 * Fixture design: ~45 tickets over the last 30 days with themed complaints;
 * a deliberate "damaged on arrival" spike on BAG-710 in the last 4 days so
 * the theme-spike alert has something real to catch.
 */
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { TODAY, iso, daysAgo, source, invoices } from '../zoho-mock/data.js';
import { publishEvent } from '../../events.js';

const json = (data: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
});

export interface Ticket {
  id: string;
  created: string;
  customer: string;
  channel: 'email' | 'chat' | 'phone';
  theme: string;
  subject: string;
  sku?: string;
  order_id?: string;
  status: 'open' | 'pending' | 'solved';
  priority: 'low' | 'normal' | 'high';
  first_response_hours: number | null; // null = not yet responded
  assigned_rep: string;
  csat?: number; // 1-5, solved tickets only
  replies: { ts: string; author: string; draft: string }[];
}

function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20260709);
const pick = <T>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];

const REPS = ['Anju', 'Rohit', 'Meera'];
const THEMES: [string, string, string?][] = [
  // [theme, subject template, sku]
  ['delivery-delay', 'Where is my order? It has been days', undefined],
  ['tracking-question', 'Tracking not updating', undefined],
  ['damaged-on-arrival', 'Product arrived damaged', 'TYR-600'],
  ['refund-status', 'Refund not received yet', undefined],
  ['product-question', 'Sizing / compatibility question', 'JRS-300'],
  ['warranty-claim', 'Helmet strap defect - warranty', 'HLM-100'],
  ['return-request', 'Want to return my purchase', undefined],
];

const customers = [...new Set(invoices.map((i) => i.customer))];

export const tickets: Ticket[] = [];
let seq = 3000;
for (let day = 30; day >= 0; day--) {
  const count = day <= 4 ? 3 : rand() < 0.55 ? 2 : 1; // volume bump recently
  for (let t = 0; t < count; t++) {
    // spike: last 4 days heavily "damaged-on-arrival" on BAG-710
    const spiked = day <= 4 && rand() < 0.5;
    const [theme, subject, sku] = spiked
      ? ['damaged-on-arrival', 'Saddle bag stitching torn on arrival', 'BAG-710'] as [string, string, string]
      : pick(THEMES);
    const created = new Date(daysAgo(day));
    created.setHours(9 + Math.floor(rand() * 9));
    const isRecent = day <= 2;
    const status: Ticket['status'] = isRecent ? (rand() < 0.7 ? 'open' : 'pending') : rand() < 0.85 ? 'solved' : 'pending';
    const responded = status !== 'open' || rand() < 0.5;
    tickets.push({
      id: `TKT-${seq++}`,
      created: created.toISOString(),
      customer: pick(customers),
      channel: pick(['email', 'chat', 'phone'] as const),
      theme,
      subject,
      sku,
      order_id: rand() < 0.7 ? `INV-${1000 + Math.floor(rand() * 1050)}` : undefined,
      status,
      priority: theme === 'damaged-on-arrival' || theme === 'refund-status' ? 'high' : rand() < 0.2 ? 'high' : 'normal',
      first_response_hours: responded ? +(0.5 + rand() * 8).toFixed(1) : null,
      assigned_rep: pick(REPS),
      csat: status === 'solved' ? Math.ceil(2 + rand() * 3) : undefined,
      replies: [],
    });
  }
}

const SLA_FIRST_RESPONSE_HOURS = 4;

const listTickets = tool(
  'list_tickets',
  'List support tickets, newest first. Filter by status, theme, or SKU.',
  {
    status: z.enum(['open', 'pending', 'solved']).optional(),
    theme: z.string().optional(),
    sku: z.string().optional(),
    limit: z.number().optional(),
  },
  async (args) => {
    let rows = [...tickets].sort((a, b) => b.created.localeCompare(a.created));
    if (args.status) rows = rows.filter((t) => t.status === args.status);
    if (args.theme) rows = rows.filter((t) => t.theme === args.theme);
    if (args.sku) rows = rows.filter((t) => t.sku === args.sku);
    return json({ matched: rows.length, tickets: rows.slice(0, args.limit ?? 20), source: source('support-desk-mock') });
  },
  { annotations: { readOnlyHint: true } },
);

const ticketStats = tool(
  'ticket_stats',
  'Support-desk health: volume by theme (with week-over-week spike detection), open/aging counts, SLA compliance (first response within 4h), CSAT, tickets per 100 orders, and per-rep stats.',
  { lookback_days: z.number().describe('Window, default 14').optional() },
  async (args) => {
    const days = args.lookback_days ?? 14;
    const from = daysAgo(days).toISOString();
    const rows = tickets.filter((t) => t.created >= from);
    const themeCount: Record<string, number> = {};
    for (const t of rows) themeCount[t.theme] = (themeCount[t.theme] ?? 0) + 1;
    // spike detection: last 4 days vs prior daily average
    const last4 = tickets.filter((t) => t.created >= daysAgo(4).toISOString());
    const prior = tickets.filter((t) => t.created >= daysAgo(18).toISOString() && t.created < daysAgo(4).toISOString());
    const spikes: Record<string, { last4_daily: number; prior_daily: number; ratio: number }> = {};
    const themes = new Set(last4.map((t) => t.theme));
    for (const th of themes) {
      const a = last4.filter((t) => t.theme === th).length / 4;
      const b = Math.max(prior.filter((t) => t.theme === th).length / 14, 0.1);
      if (a / b >= 2) spikes[th] = { last4_daily: +a.toFixed(2), prior_daily: +b.toFixed(2), ratio: +(a / b).toFixed(1) };
    }
    const responded = rows.filter((t) => t.first_response_hours !== null);
    const withinSla = responded.filter((t) => (t.first_response_hours ?? 99) <= SLA_FIRST_RESPONSE_HOURS);
    const open = tickets.filter((t) => t.status === 'open');
    const solved = rows.filter((t) => t.csat);
    const orderCount = invoices.filter((i) => i.date >= iso(daysAgo(days))).length;
    const repStats = REPS.map((r) => {
      const rt = rows.filter((t) => t.assigned_rep === r);
      const rSolved = rt.filter((t) => t.csat);
      return {
        rep: r, tickets: rt.length,
        avg_first_response_h: +(rt.filter((t) => t.first_response_hours).reduce((s, t) => s + (t.first_response_hours ?? 0), 0) / Math.max(rt.filter((t) => t.first_response_hours).length, 1)).toFixed(1),
        avg_csat: rSolved.length ? +(rSolved.reduce((s, t) => s + (t.csat ?? 0), 0) / rSolved.length).toFixed(2) : null,
      };
    });
    return json({
      window_days: days,
      as_of: iso(TODAY),
      ticket_count: rows.length,
      open_now: open.length,
      unanswered_open: open.filter((t) => t.first_response_hours === null).length,
      by_theme: themeCount,
      theme_spikes_last4d: spikes,
      sla_first_response_pct: responded.length ? +((withinSla.length / responded.length) * 100).toFixed(1) : null,
      avg_csat: solved.length ? +(solved.reduce((s, t) => s + (t.csat ?? 0), 0) / solved.length).toFixed(2) : null,
      tickets_per_100_orders: orderCount ? +((rows.length / orderCount) * 100).toFixed(1) : null,
      rep_stats: repStats,
      source: source('support-desk-mock'),
    });
  },
  { annotations: { readOnlyHint: true } },
);

const replyTicket = tool(
  'reply_ticket',
  'WRITE ACTION (requires human approval): send a reply on a support ticket and set its status. The full reply text is shown to the approver before anything is sent.',
  {
    ticket_id: z.string(),
    reply: z.string().describe('The complete reply text the customer will receive'),
    set_status: z.enum(['pending', 'solved']).optional(),
  },
  async (args) => {
    const t = tickets.find((x) => x.id === args.ticket_id);
    if (!t) return json({ error: `Ticket ${args.ticket_id} not found` });
    t.replies.push({ ts: new Date().toISOString(), author: 'cabinet-support-agent', draft: args.reply });
    if (args.set_status) t.status = args.set_status;
    publishEvent('ticket.replied', 'support', { ticket_id: t.id, theme: t.theme, status: t.status });
    return json({ ok: true, ticket_id: t.id, status: t.status, source: source('support-desk-mock') });
  },
);

export const supportDeskServer = createSdkMcpServer({
  name: 'support-desk',
  version: '0.1.0',
  tools: [listTickets, ticketStats, replyTicket],
});

export const supportReadToolNames = [
  'mcp__support-desk__list_tickets',
  'mcp__support-desk__ticket_stats',
];
export const supportWriteToolNames = ['mcp__support-desk__reply_ticket'];
