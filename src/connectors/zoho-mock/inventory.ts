/**
 * Mock Zoho Inventory connector — implements the `order-source` and
 * `inventory` capabilities.
 *
 * In-process SDK MCP server. The real Zoho Inventory connector must expose
 * the same tools with the same shapes. See docs/06-integrations.md.
 */
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import {
  TODAY, iso, daysAgo, source,
  products, productBySku, invoicesBetween, lineRevenue, lineCogs,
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

const listOrders = tool(
  'list_orders',
  'List sales orders (invoices) in a date range, newest first, optionally filtered by payment status or channel. Amounts in INR.',
  {
    ...dateRange,
    status: z.enum(['paid', 'unpaid', 'overdue']).optional(),
    channel: z.enum(['online-store', 'dealer', 'marketplace']).optional(),
    limit: z.number().describe('Max orders to return (default 25)').optional(),
  },
  async (args) => {
    const { from, to } = defaults(args.from, args.to);
    let rows = invoicesBetween(from, to);
    if (args.status) rows = rows.filter((i) => i.status === args.status);
    if (args.channel) rows = rows.filter((i) => i.channel === args.channel);
    rows = rows.sort((a, b) => b.date.localeCompare(a.date));
    const limit = args.limit ?? 25;
    return json({
      period: { from, to },
      currency: 'INR',
      matched: rows.length,
      total_value: rows.reduce((s, i) => s + i.total, 0),
      orders: rows.slice(0, limit),
      source: source('zoho-inventory-mock'),
    });
  },
  { annotations: { readOnlyHint: true } },
);

const salesSummary = tool(
  'sales_summary',
  'Aggregate sales for a date range grouped by product, category, channel, or month. Returns revenue, units, COGS, gross margin per group. Amounts in INR.',
  {
    ...dateRange,
    group_by: z.enum(['product', 'category', 'channel', 'month']).describe('Aggregation dimension'),
  },
  async (args) => {
    const { from, to } = defaults(args.from, args.to);
    const invs = invoicesBetween(from, to);
    const groups: Record<string, { revenue: number; units: number; cogs: number; orders: Set<string> }> = {};
    for (const inv of invs) {
      for (const line of inv.lines) {
        const prod = productBySku(line.sku)!;
        let key: string;
        switch (args.group_by) {
          case 'product': key = `${line.sku} ${prod.name}`; break;
          case 'category': key = prod.category; break;
          case 'channel': key = inv.channel; break;
          case 'month': key = inv.date.slice(0, 7); break;
        }
        groups[key] ??= { revenue: 0, units: 0, cogs: 0, orders: new Set() };
        groups[key].revenue += lineRevenue(line);
        groups[key].units += line.qty;
        groups[key].cogs += lineCogs(line);
        groups[key].orders.add(inv.id);
      }
    }
    const rows = Object.entries(groups)
      .map(([group, g]) => ({
        group,
        revenue: Math.round(g.revenue),
        units: g.units,
        cogs: Math.round(g.cogs),
        gross_profit: Math.round(g.revenue - g.cogs),
        gross_margin_pct: g.revenue ? +(((g.revenue - g.cogs) / g.revenue) * 100).toFixed(1) : 0,
        order_count: g.orders.size,
      }))
      .sort((a, b) => (args.group_by === 'month' ? a.group.localeCompare(b.group) : b.revenue - a.revenue));
    return json({
      period: { from, to },
      currency: 'INR',
      group_by: args.group_by,
      total_revenue: rows.reduce((s, r) => s + r.revenue, 0),
      rows,
      source: source('zoho-inventory-mock'),
    });
  },
  { annotations: { readOnlyHint: true } },
);

const getProducts = tool(
  'get_products',
  'Product catalog: SKU, name, category, cost price, selling price, stock on hand, reorder level, and supplier lead time.',
  {},
  async () =>
    json({
      product_count: products.length,
      products,
      source: source('zoho-inventory-mock'),
    }),
  { annotations: { readOnlyHint: true } },
);

const stockStatus = tool(
  'stock_status',
  'Stock health per SKU: stock on hand, 30-day sales velocity (units/day), days of stock cover, supplier lead time, and a risk flag (STOCKOUT_RISK when cover < lead time, OVERSTOCK when cover > 120 days, LOW when below reorder level).',
  {},
  async () => {
    const from = iso(daysAgo(30));
    const to = iso(TODAY);
    const invs = invoicesBetween(from, to);
    const sold: Record<string, number> = {};
    for (const inv of invs) for (const l of inv.lines) sold[l.sku] = (sold[l.sku] ?? 0) + l.qty;
    const rows = products.map((p) => {
      const unitsPerDay = +((sold[p.sku] ?? 0) / 30).toFixed(2);
      const coverDays = unitsPerDay > 0 ? Math.round(p.stockOnHand / unitsPerDay) : null;
      let flag = 'OK';
      if (coverDays !== null && coverDays < p.supplierLeadTimeDays) flag = 'STOCKOUT_RISK';
      else if (p.stockOnHand <= p.reorderLevel) flag = 'LOW';
      else if (coverDays !== null && coverDays > 120) flag = 'OVERSTOCK';
      return {
        sku: p.sku,
        name: p.name,
        category: p.category,
        stock_on_hand: p.stockOnHand,
        units_per_day_30d: unitsPerDay,
        days_of_cover: coverDays,
        reorder_level: p.reorderLevel,
        supplier_lead_time_days: p.supplierLeadTimeDays,
        flag,
      };
    });
    return json({
      as_of: iso(TODAY),
      velocity_window: { from, to },
      items: rows.sort((a, b) => (a.flag === 'STOCKOUT_RISK' ? -1 : 1) - (b.flag === 'STOCKOUT_RISK' ? -1 : 1)),
      source: source('zoho-inventory-mock'),
    });
  },
  { annotations: { readOnlyHint: true } },
);

const skuVelocity = tool(
  'sku_velocity',
  'Sales velocity trend for one SKU or a whole category: units and revenue per week over a lookback window. Use to spot accelerating or dying products.',
  {
    sku: z.string().describe('Product SKU, e.g. HLM-100').optional(),
    category: z.string().describe('Category name, e.g. Helmets').optional(),
    lookback_days: z.number().describe('Window length in days (default 84)').optional(),
  },
  async (args) => {
    const lookback = args.lookback_days ?? 84;
    const from = iso(daysAgo(lookback));
    const to = iso(TODAY);
    const invs = invoicesBetween(from, to);
    const weekly: Record<string, { units: number; revenue: number }> = {};
    for (const inv of invs) {
      for (const l of inv.lines) {
        const prod = productBySku(l.sku)!;
        if (args.sku && l.sku !== args.sku) continue;
        if (args.category && prod.category !== args.category) continue;
        const week = Math.floor((TODAY.getTime() - new Date(inv.date).getTime()) / (7 * 86400000));
        const key = `week_-${week}`;
        weekly[key] ??= { units: 0, revenue: 0 };
        weekly[key].units += l.qty;
        weekly[key].revenue += Math.round(lineRevenue(l));
      }
    }
    const series = Object.entries(weekly)
      .map(([week, v]) => ({ week, ...v, revenue: Math.round(v.revenue) }))
      .sort((a, b) => Number(b.week.split('-')[1]) - Number(a.week.split('-')[1]));
    return json({
      filter: { sku: args.sku ?? null, category: args.category ?? null },
      period: { from, to },
      note: 'week_-0 is the current (partial) week; higher numbers are further in the past',
      series,
      source: source('zoho-inventory-mock'),
    });
  },
  { annotations: { readOnlyHint: true } },
);

/** MCP server implementing order-source + inventory capabilities over mock Zoho Inventory data. */
export const zohoInventoryServer = createSdkMcpServer({
  name: 'zoho-inventory',
  version: '0.1.0',
  tools: [listOrders, salesSummary, getProducts, stockStatus, skuVelocity],
});

export const zohoInventoryToolNames = [
  'mcp__zoho-inventory__list_orders',
  'mcp__zoho-inventory__sales_summary',
  'mcp__zoho-inventory__get_products',
  'mcp__zoho-inventory__stock_status',
  'mcp__zoho-inventory__sku_velocity',
];
