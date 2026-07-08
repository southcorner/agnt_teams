/**
 * Mock Zoho Books connector — implements the `accounting-ledger` capability.
 *
 * In-process SDK MCP server. The real Zoho Books connector must expose the
 * same tools with the same shapes; agents depend on this contract, not on
 * Zoho specifics. See docs/06-integrations.md.
 */
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import {
  TODAY, iso, daysAgo, source,
  invoices, invoicesBetween, lineRevenue, lineCogs,
  expenses, bills, bankAccounts,
} from './data.js';

const json = (data: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
});

const dateRange = {
  from: z.string().describe('Start date, ISO YYYY-MM-DD. Defaults to 30 days ago.').optional(),
  to: z.string().describe('End date, ISO YYYY-MM-DD. Defaults to today.').optional(),
};
const defaults = (from?: string, to?: string) => ({
  from: from ?? iso(daysAgo(30)),
  to: to ?? iso(TODAY),
});

const getPnl = tool(
  'get_pnl',
  'Profit & loss statement for a date range: revenue, COGS, gross margin, operating expenses by category, and net profit. Amounts in INR.',
  dateRange,
  async (args) => {
    const { from, to } = defaults(args.from, args.to);
    const invs = invoicesBetween(from, to);
    const revenue = Math.round(invs.reduce((s, i) => s + i.lines.reduce((a, l) => a + lineRevenue(l), 0), 0));
    const cogs = Math.round(invs.reduce((s, i) => s + i.lines.reduce((a, l) => a + lineCogs(l), 0), 0));
    const grossProfit = revenue - cogs;
    const opexRows = expenses.filter((e) => e.date >= from && e.date <= to);
    const opexByCategory: Record<string, number> = {};
    for (const e of opexRows) opexByCategory[e.category] = (opexByCategory[e.category] ?? 0) + e.amount;
    const totalOpex = Object.values(opexByCategory).reduce((a, b) => a + b, 0);
    return json({
      period: { from, to },
      currency: 'INR',
      revenue,
      cogs,
      gross_profit: grossProfit,
      gross_margin_pct: revenue ? +((grossProfit / revenue) * 100).toFixed(1) : 0,
      operating_expenses: opexByCategory,
      total_operating_expenses: totalOpex,
      net_profit: grossProfit - totalOpex,
      net_margin_pct: revenue ? +(((grossProfit - totalOpex) / revenue) * 100).toFixed(1) : 0,
      invoice_count: invs.length,
      source: source('zoho-books-mock'),
    });
  },
  { annotations: { readOnlyHint: true } },
);

const getExpenses = tool(
  'get_expenses',
  'Operating expense entries for a date range, optionally filtered by category. Returns individual entries plus per-category totals. Amounts in INR.',
  {
    ...dateRange,
    category: z.string().describe('Filter to one expense category (e.g. "Marketing - Ads")').optional(),
  },
  async (args) => {
    const { from, to } = defaults(args.from, args.to);
    let rows = expenses.filter((e) => e.date >= from && e.date <= to);
    if (args.category) rows = rows.filter((e) => e.category === args.category);
    const byCategory: Record<string, number> = {};
    for (const e of rows) byCategory[e.category] = (byCategory[e.category] ?? 0) + e.amount;
    return json({
      period: { from, to },
      currency: 'INR',
      totals_by_category: byCategory,
      total: rows.reduce((s, e) => s + e.amount, 0),
      entries: rows,
      source: source('zoho-books-mock'),
    });
  },
  { annotations: { readOnlyHint: true } },
);

function ageBuckets<T>(rows: T[], dueDateOf: (r: T) => string, amountOf: (r: T) => number) {
  const buckets = { current: 0, '1-30_days': 0, '31-60_days': 0, '61-90_days': 0, over_90_days: 0 };
  const detail: { row: T; days_overdue: number }[] = [];
  for (const r of rows) {
    const overdueDays = Math.floor((TODAY.getTime() - new Date(dueDateOf(r)).getTime()) / 86400000);
    const amt = amountOf(r);
    if (overdueDays <= 0) buckets.current += amt;
    else if (overdueDays <= 30) buckets['1-30_days'] += amt;
    else if (overdueDays <= 60) buckets['31-60_days'] += amt;
    else if (overdueDays <= 90) buckets['61-90_days'] += amt;
    else buckets.over_90_days += amt;
    detail.push({ row: r, days_overdue: Math.max(0, overdueDays) });
  }
  return { buckets, detail };
}

const getArAging = tool(
  'get_ar_aging',
  'Accounts receivable aging: unpaid and overdue customer invoices grouped into aging buckets, with the individual invoices. Amounts in INR.',
  {},
  async () => {
    const open = invoices.filter((i) => i.status !== 'paid');
    const { buckets, detail } = ageBuckets(open, (i) => i.dueDate, (i) => i.total);
    const worst = detail
      .filter((d) => d.days_overdue > 0)
      .sort((a, b) => b.days_overdue - a.days_overdue)
      .slice(0, 10)
      .map((d) => ({ ...d.row, days_overdue: d.days_overdue }));
    return json({
      as_of: iso(TODAY),
      currency: 'INR',
      total_receivable: open.reduce((s, i) => s + i.total, 0),
      open_invoice_count: open.length,
      aging_buckets: buckets,
      most_overdue_invoices: worst,
      source: source('zoho-books-mock'),
    });
  },
  { annotations: { readOnlyHint: true } },
);

const getApAging = tool(
  'get_ap_aging',
  'Accounts payable aging: open and overdue supplier bills grouped into aging buckets, with the individual bills. Amounts in INR.',
  {},
  async () => {
    const open = bills.filter((b) => b.status !== 'paid');
    const { buckets } = ageBuckets(open, (b) => b.dueDate, (b) => b.amount);
    return json({
      as_of: iso(TODAY),
      currency: 'INR',
      total_payable: open.reduce((s, b) => s + b.amount, 0),
      open_bill_count: open.length,
      aging_buckets: buckets,
      open_bills: open,
      source: source('zoho-books-mock'),
    });
  },
  { annotations: { readOnlyHint: true } },
);

const getCashPosition = tool(
  'get_cash_position',
  'Current cash position: bank account balances, total cash, trailing-3-month average monthly net burn/generation, and estimated runway. Amounts in INR.',
  {},
  async () => {
    const totalCash = bankAccounts.reduce((s, a) => s + a.balance, 0);
    // trailing 90 days cashflow approximation: paid revenue in minus expenses out
    const from = iso(daysAgo(90));
    const to = iso(TODAY);
    const paidRevenue = invoicesBetween(from, to)
      .filter((i) => i.status === 'paid')
      .reduce((s, i) => s + i.total, 0);
    const cogsOut = invoicesBetween(from, to).reduce((s, i) => s + i.lines.reduce((a, l) => a + lineCogs(l), 0), 0);
    const opexOut = expenses.filter((e) => e.date >= from && e.date <= to).reduce((s, e) => s + e.amount, 0);
    const monthlyNet = Math.round((paidRevenue - cogsOut - opexOut) / 3);
    return json({
      as_of: iso(TODAY),
      currency: 'INR',
      accounts: bankAccounts,
      total_cash: totalCash,
      trailing_90d: { collected_revenue: paidRevenue, cogs: Math.round(cogsOut), operating_expenses: opexOut },
      avg_monthly_net_cashflow: monthlyNet,
      runway_note: monthlyNet >= 0
        ? 'cash-generating at current run rate'
        : `~${Math.floor(totalCash / -monthlyNet)} months of runway at current burn`,
      source: source('zoho-books-mock'),
    });
  },
  { annotations: { readOnlyHint: true } },
);

/** MCP server implementing the accounting-ledger capability over mock Zoho Books data. */
export const zohoBooksServer = createSdkMcpServer({
  name: 'zoho-books',
  version: '0.1.0',
  tools: [getPnl, getExpenses, getArAging, getApAging, getCashPosition],
});

export const zohoBooksToolNames = [
  'mcp__zoho-books__get_pnl',
  'mcp__zoho-books__get_expenses',
  'mcp__zoho-books__get_ar_aging',
  'mcp__zoho-books__get_ap_aging',
  'mcp__zoho-books__get_cash_position',
];
