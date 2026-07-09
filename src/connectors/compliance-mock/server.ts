/**
 * Mock compliance/fin-ops connector — statutory calendar, vendor contracts,
 * and bank-reconciliation exceptions (docs/02-agent-roster.md #10).
 * Read-only; reminder emails would go via the (future) email connector.
 */
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { TODAY, iso, source } from '../zoho-mock/data.js';

const json = (data: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
});

/** Next occurrence of a monthly statutory day-of-month, relative to today. */
function nextDue(dayOfMonth: number): Date {
  const d = new Date(TODAY.getFullYear(), TODAY.getMonth(), dayOfMonth);
  if (d < TODAY) d.setMonth(d.getMonth() + 1);
  return d;
}
const daysUntil = (d: Date) => Math.ceil((d.getTime() - TODAY.getTime()) / 86400000);

interface Filing {
  filing: string;
  description: string;
  due: string;
  days_left: number;
  prep_status: 'ready' | 'in-progress' | 'not-started';
  owner: string;
}

function filings(): Filing[] {
  const rows: [string, string, number, Filing['prep_status'], string][] = [
    ['GSTR-1', 'GST outward supplies return (monthly)', 11, 'in-progress', 'CA Associates'],
    ['GSTR-3B', 'GST summary return + payment (monthly)', 20, 'not-started', 'CA Associates'],
    ['TDS deposit', 'TDS deducted last month — deposit', 7, 'ready', 'Accounts'],
    ['PF & ESI', 'Provident fund + ESI contribution', 15, 'in-progress', 'Accounts'],
  ];
  return rows.map(([filing, description, dom, prep_status, owner]) => {
    const due = nextDue(dom);
    return { filing, description, due: iso(due), days_left: daysUntil(due), prep_status, owner };
  }).sort((a, b) => a.days_left - b.days_left);
}

const contracts = [
  { vendor: 'Shiprocket', service: 'Shipping aggregation', annual_value: 744000, renewal: iso(new Date(TODAY.getTime() + 12 * 86400000)), auto_renew: true, notice_days: 30 },
  { vendor: 'Skyline Properties', service: 'Warehouse + office lease', annual_value: 1020000, renewal: iso(new Date(TODAY.getTime() + 96 * 86400000)), auto_renew: false, notice_days: 60 },
  { vendor: 'Zoho Corp', service: 'Books + Inventory + Desk suite', annual_value: 168000, renewal: iso(new Date(TODAY.getTime() + 41 * 86400000)), auto_renew: true, notice_days: 15 },
  { vendor: 'PackWell Supplies', service: 'Packaging rate contract', annual_value: 216000, renewal: iso(new Date(TODAY.getTime() + 5 * 86400000)), auto_renew: true, notice_days: 7 },
];

const reconExceptions = [
  { bank_ref: 'NEFT-88121', date: iso(new Date(TODAY.getTime() - 9 * 86400000)), amount: 118000, direction: 'credit', note: 'No matching invoice receipt in books — possibly dealer paying two invoices in one transfer' },
  { bank_ref: 'UPI-45102', date: iso(new Date(TODAY.getTime() - 6 * 86400000)), amount: 4250, direction: 'debit', note: 'No expense entry — unrecorded purchase?' },
  { bank_ref: 'CHQ-001873', date: iso(new Date(TODAY.getTime() - 21 * 86400000)), amount: 86000, direction: 'debit', note: 'Cheque issued, not presented — stale-risk in 70 days' },
  { bank_ref: 'IMPS-77410', date: iso(new Date(TODAY.getTime() - 3 * 86400000)), amount: 12500, direction: 'credit', note: 'Unidentified payer' },
];

const complianceCalendar = tool(
  'compliance_calendar',
  'Upcoming statutory filings (GST, TDS, PF/ESI) with due dates, days left, preparation status, and owner. Flag anything due within its preparation lead time that is not ready.',
  { days_ahead: z.number().describe('Horizon, default 35').optional() },
  async (args) => {
    const rows = filings().filter((f) => f.days_left <= (args.days_ahead ?? 35));
    return json({ as_of: iso(TODAY), filings: rows, at_risk: rows.filter((f) => f.days_left <= 7 && f.prep_status !== 'ready'), source: source('compliance-mock') });
  },
  { annotations: { readOnlyHint: true } },
);

const contractRegister = tool(
  'contract_register',
  'Vendor contract register: annual value, renewal date, auto-renew flag, and required notice period. Flags contracts whose decision window (renewal minus notice) is open or near.',
  {},
  async () => {
    const rows = contracts.map((c) => {
      const renewalIn = daysUntil(new Date(c.renewal));
      return { ...c, renewal_in_days: renewalIn, decision_window_open: renewalIn <= c.notice_days };
    });
    return json({ as_of: iso(TODAY), contracts: rows, source: source('compliance-mock') });
  },
  { annotations: { readOnlyHint: true } },
);

const reconciliationExceptions = tool(
  'reconciliation_exceptions',
  'Unmatched entries between bank statement and books, with suggested causes. These block a clean month-end close.',
  {},
  async () =>
    json({
      as_of: iso(TODAY),
      exception_count: reconExceptions.length,
      total_unmatched_value: reconExceptions.reduce((s, e) => s + e.amount, 0),
      exceptions: reconExceptions,
      source: source('compliance-mock'),
    }),
  { annotations: { readOnlyHint: true } },
);

export const complianceServer = createSdkMcpServer({
  name: 'compliance',
  version: '0.1.0',
  tools: [complianceCalendar, contractRegister, reconciliationExceptions],
});

export const complianceToolNames = [
  'mcp__compliance__compliance_calendar',
  'mcp__compliance__contract_register',
  'mcp__compliance__reconciliation_exceptions',
];
