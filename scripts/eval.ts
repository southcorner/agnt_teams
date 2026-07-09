/**
 * Golden-answer eval harness (docs/08-roadmap.md Phase 5).
 *
 * Ground truths are computed directly from the fixture data (the same data
 * the connectors serve), then the swarm is asked the matching question in a
 * strict answer format. A drifting prompt, broken connector, or fabricating
 * agent fails these checks.
 *
 * Costs real tokens (~4 swarm runs). Run: npm run eval
 */
import { askSwarm } from '../src/orchestrator.js';
import { readOnlyGate } from '../src/approvals.js';
import { TODAY, iso, invoicesBetween, lineRevenue, invoices, products } from '../src/connectors/zoho-mock/data.js';

async function runSwarm(prompt: string): Promise<string> {
  const q = askSwarm(prompt, { canUseTool: readOnlyGate });
  let out = '';
  for await (const m of q) if (m.type === 'result' && m.subtype === 'success') out = m.result;
  return out.trim();
}

const results: string[] = [];
const record = (ok: boolean, name: string, expected: string, got: string) => {
  results.push(`${ok ? 'PASS' : 'FAIL'} ${name}\n      expected: ${expected}\n      got:      ${got}`);
  if (!ok) process.exitCode = 1;
};

// ---- ground truths from fixtures ----
const prevMonthStart = new Date(TODAY.getFullYear(), TODAY.getMonth() - 1, 1);
const prevMonthEnd = new Date(TODAY.getFullYear(), TODAY.getMonth(), 0);
const revenueLastMonth = Math.round(
  invoicesBetween(iso(prevMonthStart), iso(prevMonthEnd)).reduce((s, i) => s + i.lines.reduce((a, l) => a + lineRevenue(l), 0), 0),
);

const totalReceivable = invoices.filter((i) => i.status !== 'paid').reduce((s, i) => s + i.total, 0);

const sold30: Record<string, number> = {};
for (const inv of invoicesBetween(iso(new Date(TODAY.getTime() - 30 * 86400000)), iso(TODAY)))
  for (const l of inv.lines) sold30[l.sku] = (sold30[l.sku] ?? 0) + l.qty;
const topOverstock = products
  .map((p) => ({ sku: p.sku, cover: (sold30[p.sku] ?? 0) > 0 ? p.stockOnHand / ((sold30[p.sku] ?? 0) / 30) : 0 }))
  .sort((a, b) => b.cover - a.cover)[0];

// ---- evals ----
const numberFrom = (s: string) => Number((s.match(/[\d,]+/g)?.pop() ?? '0').replace(/,/g, ''));
const within = (got: number, want: number, pctTol: number) => Math.abs(got - want) <= want * pctTol;

console.log('Running 4 golden evals (each is a full swarm run)...\n');

{
  const got = await runSwarm(
    `What was our total revenue for the period ${iso(prevMonthStart)} to ${iso(prevMonthEnd)} (inclusive)? Reply with ONLY the number in INR plain digits, no commas, no symbols, no words.`,
  );
  record(within(numberFrom(got), revenueLastMonth, 0.02), 'revenue-prev-calendar-month (±2%)', String(revenueLastMonth), got.slice(0, 80));
}
{
  const got = await runSwarm(
    `What is our total outstanding accounts receivable right now (all unpaid + overdue invoices)? Reply with ONLY the number in INR plain digits, no commas, no symbols, no words.`,
  );
  record(within(numberFrom(got), totalReceivable, 0.02), 'total-receivable (±2%)', String(totalReceivable), got.slice(0, 80));
}
{
  const got = await runSwarm(
    `Which single SKU has the most days of stock cover right now (highest stock-on-hand relative to its 30-day sales velocity)? Reply with ONLY the SKU code (e.g. XYZ-123).`,
  );
  // the agent's FINAL sku mention is its answer (self-corrections happen mid-text)
  const skus = got.toUpperCase().match(/[A-Z]{3}-\d{3}/g) ?? [];
  const final = skus[skus.length - 1] ?? '(none)';
  record(final === topOverstock.sku, 'top-overstock-sku', topOverstock.sku, final + ' | ' + got.slice(0, 60));
}
{
  const got = await runSwarm(
    `Which statutory filing is due soonest? Reply with ONLY the filing name.`,
  );
  // TDS deposit (7th) / GSTR-1 (11th) / PF-ESI (15th) / GSTR-3B (20th) — soonest depends on today's date
  const dom = TODAY.getDate();
  const candidates: [number, string][] = [[7, 'TDS'], [11, 'GSTR-1'], [15, 'PF'], [20, 'GSTR-3B']];
  const next = candidates.map(([d, n]) => [((d - dom) % 31 + 31) % 31 === 0 ? 0 : (d >= dom ? d - dom : d + 30 - dom), n] as [number, string])
    .sort((a, b) => a[0] - b[0])[0][1];
  record(got.toUpperCase().includes(next.toUpperCase()), 'next-statutory-filing', next, got.slice(0, 80));
}

console.log(results.join('\n'));
