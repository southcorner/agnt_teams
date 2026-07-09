/**
 * Mock storefront/fulfilment connector — implements the `order-source`
 * (fulfilment side) and `fulfilment` capabilities (docs/06-integrations.md).
 *
 * This is the swarm's first WRITE surface. create_shipment and mark_delivered
 * mutate persisted state and publish events to the bus; both are gated by the
 * human approval queue (docs/07-security-and-guardrails.md) — the agent can
 * request them, but they only execute after CEO approval.
 */
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { TODAY, iso, source, invoices } from '../zoho-mock/data.js';
import { getFulfilment, setFulfilment, allFulfilments } from '../state.js';
import { publishEvent, readEvents } from '../../events.js';

const json = (data: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
});

const CARRIERS = ['Delhivery', 'BlueDart', 'DTDC', 'Ekart'];

/**
 * Fulfilment semantics over the fixture invoices:
 * - dealer orders are picked up, not shipped — excluded from the queue
 * - online-store / marketplace orders older than 4 days count as delivered (baseline history)
 * - orders from the last 4 days are PENDING unless the overlay says shipped/delivered
 */
function fulfilmentStatus(orderId: string, dateIso: string, channel: string): string {
  if (channel === 'dealer') return 'n/a (dealer pickup)';
  const overlay = getFulfilment(orderId);
  if (overlay) return overlay.status;
  const ageDays = Math.floor((TODAY.getTime() - new Date(dateIso).getTime()) / 86400000);
  return ageDays > 4 ? 'delivered' : 'pending';
}

function pendingOrders() {
  return invoices
    .filter((i) => i.channel !== 'dealer')
    .filter((i) => fulfilmentStatus(i.id, i.date, i.channel) === 'pending')
    .sort((a, b) => a.date.localeCompare(b.date));
}

const getFulfilmentQueue = tool(
  'get_fulfilment_queue',
  'Orders awaiting fulfilment (online-store + marketplace), oldest first, with age in days and an SLA flag (BREACH when older than 2 days). Ship-from location is the main warehouse.',
  {},
  async () => {
    const rows = pendingOrders().map((i) => {
      const ageDays = Math.floor((TODAY.getTime() - new Date(i.date).getTime()) / 86400000);
      return {
        order_id: i.id,
        date: i.date,
        customer: i.customer,
        channel: i.channel,
        value: i.total,
        items: i.lines.map((l) => `${l.sku} x${l.qty}`).join(', '),
        age_days: ageDays,
        sla: ageDays > 2 ? 'BREACH' : 'OK',
      };
    });
    return json({
      as_of: iso(TODAY),
      pending_count: rows.length,
      sla_breaches: rows.filter((r) => r.sla === 'BREACH').length,
      queue: rows,
      source: source('storefront-mock'),
    });
  },
  { annotations: { readOnlyHint: true } },
);

const upcomingPlatformPayments = tool(
  'upcoming_platform_payments',
  'Upcoming platform/service charges tied to the store: Shopify subscription + app charges, payment-gateway fee debits, and marketplace fee settlements — amount, due date, days left, and payment method. These auto-debit; the point is cash-planning visibility.',
  {},
  async () => {
    const due = (days: number) => {
      const d = new Date(TODAY);
      d.setDate(d.getDate() + days);
      return { due_date: iso(d), days_left: days };
    };
    const payments = [
      { provider: 'Shopify', description: 'Monthly subscription (Grow plan) + app charges (3 apps)', amount: 24870, ...due(4), method: 'card auto-charge', note: 'card on file expires next month — update to avoid a failed charge' },
      { provider: 'Razorpay', description: 'Payment-gateway fees for July settlements (auto-deducted)', amount: 18400, ...due(7), method: 'deducted from settlements' },
      { provider: 'Amazon Marketplace', description: 'Referral + FBA fees, July cycle (invoice debit)', amount: 31250, ...due(9), method: 'marketplace balance debit' },
    ];
    return json({
      as_of: iso(TODAY),
      currency: 'INR',
      total_upcoming_30d: payments.reduce((s, p) => s + p.amount, 0),
      payments,
      source: source('storefront-mock'),
    });
  },
  { annotations: { readOnlyHint: true } },
);

const getShipments = tool(
  'get_shipments',
  'Shipments created by the swarm (this phase): order, carrier, tracking number, status, timestamps.',
  {},
  async () => {
    const rows = Object.entries(allFulfilments()).map(([orderId, f]) => ({ order_id: orderId, ...f }));
    return json({ shipment_count: rows.length, shipments: rows, source: source('storefront-mock') });
  },
  { annotations: { readOnlyHint: true } },
);

const createShipment = tool(
  'create_shipment',
  'WRITE ACTION (requires human approval): create a shipment for a pending order — books the carrier, generates a tracking number, marks the order shipped on the storefront, and notifies Sales + Accounting via the event bus. Only works on orders currently in the fulfilment queue.',
  {
    order_id: z.string().describe('Order to fulfil, e.g. INV-1234'),
    carrier: z.enum(['Delhivery', 'BlueDart', 'DTDC', 'Ekart']).describe('Carrier to book').optional(),
  },
  async (args) => {
    const order = invoices.find((i) => i.id === args.order_id);
    if (!order) return json({ error: `Order ${args.order_id} not found` });
    const status = fulfilmentStatus(order.id, order.date, order.channel);
    if (status !== 'pending') return json({ error: `Order ${args.order_id} is not pending (status: ${status})` });
    const carrier = args.carrier ?? CARRIERS[order.id.charCodeAt(order.id.length - 1) % CARRIERS.length];
    const tracking = `${carrier.slice(0, 2).toUpperCase()}${String(Math.abs(hash(order.id))).padStart(10, '0').slice(0, 10)}`;
    const record = { status: 'shipped' as const, carrier, tracking, shippedAt: new Date().toISOString() };
    setFulfilment(order.id, record);
    publishEvent('order.fulfilled', 'ecommerce', {
      order_id: order.id, carrier, tracking, value: order.total,
      customer: order.customer, channel: order.channel,
      items: order.lines.map((l) => `${l.sku} x${l.qty}`),
    });
    return json({
      ok: true,
      shipped: { order_id: order.id, ...record },
      event_published: 'order.fulfilled → Sales + Accounting notified',
      source: source('storefront-mock'),
    });
  },
);

const markDelivered = tool(
  'mark_delivered',
  'WRITE ACTION (requires human approval): mark a shipped order as delivered and publish order.delivered to the event bus.',
  { order_id: z.string() },
  async (args) => {
    const existing = getFulfilment(args.order_id);
    if (!existing || existing.status !== 'shipped') {
      return json({ error: `Order ${args.order_id} has no in-transit shipment` });
    }
    setFulfilment(args.order_id, { ...existing, status: 'delivered', deliveredAt: new Date().toISOString() });
    publishEvent('order.delivered', 'ecommerce', { order_id: args.order_id, tracking: existing.tracking });
    return json({ ok: true, order_id: args.order_id, status: 'delivered', source: source('storefront-mock') });
  },
);

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}

export const storefrontServer = createSdkMcpServer({
  name: 'storefront',
  version: '0.1.0',
  tools: [getFulfilmentQueue, getShipments, upcomingPlatformPayments, createShipment, markDelivered],
});

export const storefrontReadToolNames = [
  'mcp__storefront__get_fulfilment_queue',
  'mcp__storefront__get_shipments',
  'mcp__storefront__upcoming_platform_payments',
];
/** Write tools are NOT auto-allowed — they route through the approval gate. */
export const storefrontWriteToolNames = [
  'mcp__storefront__create_shipment',
  'mcp__storefront__mark_delivered',
];
