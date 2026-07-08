# 03 — Collaboration Model

The swarm's compounding value comes from agents reasoning across department boundaries. This document defines **who talks to whom**, **through which mechanisms**, and walks through end-to-end scenarios.

## Collaboration matrix

Read across a row: "this agent consumes from →". All exchanges flow through the mechanisms in the next section — agents never touch each other's connectors directly.

| Consumer ↓ / Provider → | HR | Accounting | Sales | Marketing | CRM | Ecommerce | Inventory | Support | Fin-Ops |
|---|---|---|---|---|---|---|---|---|---|
| **HR** | — | payroll cost views | rep performance vs. target | | | | | rep SLA/CSAT stats | |
| **Accounting** | payroll cost lines | — | revenue, COGS, margin | ad spend | | fulfilment & refund events | PO commitments | | shared deadline calendar |
| **Sales** | | COGS data | — | | pipeline for forecast | fulfilment events | stock & lead times | quality signals | |
| **Marketing** | | | revenue, product velocity, margin | — | LTV, segments, acquisition quality | | overstock positions | | |
| **CRM** | | | order history | | — | purchase/refund events | | complaint themes | |
| **Ecommerce** | | | | | customer flags (VIP handling) | — | stock levels | return reasons intake | |
| **Inventory** | | cash constraints for PO sizing | velocity & forecast | | | returns re-entering stock | — | | |
| **Support** | | | | | customer value context | order/shipment context | | — | |
| **Fin-Ops** | employee statutory data | ledger, deadlines | | | | | | | — |
| **Chief-of-Staff** | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

The user-specified flagship flows, called out explicitly:

1. **Marketing ↔ Sales:** Marketing reads sales velocity, margin, and stock data to ground campaign suggestions in what's actually selling (or overstocked), and validates platform-claimed revenue against real sales.
2. **Accounting ↔ Sales:** Accounting joins expense data with Sales revenue to produce P&L, margin analysis, and expense-vs-sales trend views.
3. **HR ↔ Sales:** HR pulls rep-wise attainment and revenue for performance reviews and incentive checks.
4. **Ecommerce → Sales + Accounting:** every fulfilment, delivery, return, and refund is announced to both agents automatically.

## Three collaboration mechanisms

### 1. Orchestrated queries (synchronous)

For questions that span domains, the **Chief-of-Staff agent** decomposes the question, queries each specialist, and fuses the answers. Specialists can also request data from each other *through the orchestrator* — a Marketing → Sales data request is a scoped, logged sub-query, not a direct connector grab.

- Every cross-agent query carries: requesting agent, purpose, data scope, timestamp — all audit-logged.
- Specialists expose a defined **query surface** to peers (e.g., Sales exposes `revenue_by(dimension, period)`, `sku_velocity(sku|category)`, `margin_by_product()`), which keeps inter-agent contracts stable even as connectors change.

### 2. Event bus (asynchronous)

Agents publish domain events; other agents subscribe. Delivery is at-least-once with idempotent handling.

**Core event catalog (v1):**

| Event | Publisher | Subscribers | Payload highlights |
|---|---|---|---|
| `order.placed` | Ecommerce | Sales, CRM, Inventory | order id, lines, channel, customer ref |
| `order.fulfilled` | Ecommerce | Sales, Accounting | order id, tracking no, carrier, ship date |
| `order.delivered` | Ecommerce | Sales, Accounting, CRM | order id, delivery date |
| `order.returned` / `order.refunded` | Ecommerce | Sales, Accounting, CRM, Support | reason code, amount, SKU |
| `stock.low` / `stock.out` | Inventory | Sales, Ecommerce, Marketing | SKU, cover days, lead time |
| `stock.overage` | Inventory | Marketing, Sales | SKU, ageing days, value locked |
| `spend.anomaly` | Accounting | Chief-of-Staff, Fin-Ops | category, deviation, vendor |
| `cash.runway_warning` | Accounting | Chief-of-Staff | runway days, burn |
| `campaign.threshold_breach` | Marketing | Chief-of-Staff, Accounting | campaign, metric, value |
| `ticket.sla_breach` / `ticket.theme_spike` | Support | Chief-of-Staff, CRM, Ecommerce | theme, volume, SKU if attributable |
| `employee.anomaly` | HR | Chief-of-Staff | type (attendance/attrition-risk), severity |
| `compliance.deadline_risk` | Fin-Ops | Chief-of-Staff, Accounting | filing, due date, prep status |

Every alert in [02 — Agent Roster](02-agent-roster.md) maps to an event; the Chief-of-Staff subscribes to everything for triage.

### 3. Shared company snapshot (state)

A normalized, periodically refreshed read model of core entities — products, customers, orders, ledger summaries, employees — that all agents can read for *fast, consistent* answers (see [04 — Architecture](04-architecture.md)). Rules:

- The snapshot is derived, never authoritative — systems of record stay authoritative.
- Every snapshot table carries `source_system` and `synced_at`; agents cite both.
- Agents fall back to live connector calls when freshness matters (cash position, order status).
- Domain-sensitive slices (payroll, individual salaries) are excluded from the shared snapshot and stay inside the owning agent's scope.

## End-to-end scenarios

### Scenario A — "Should we increase ad spend on product X?"

1. CEO asks the Chief-of-Staff in chat.
2. Chief-of-Staff decomposes: Marketing (current campaign performance for X), Sales (velocity, margin, price trend for X), Inventory (stock cover and inbound POs for X), CRM (repeat-rate and LTV of customers acquired on X).
3. Marketing reports ROAS 3.1 sales-verified; Sales reports 22% margin and rising velocity; Inventory reports **only 9 days of cover with a 21-day supplier lead time**; CRM reports healthy repeat rate.
4. Chief-of-Staff fuses: *"The campaign economics support more spend, but you'll stock out in ~9 days and the reorder lead time is 21 days — increasing spend now buys stockouts, not sales. Recommend: place the reorder first (Inventory has a PO draft ready), hold spend flat, scale in 2–3 weeks."* Each claim carries its source citation.
5. One question, four departments, an answer no single-system dashboard could give.

### Scenario B — "Why did margin drop last month?" (the P&L drill)

1. Chief-of-Staff queries Accounting for the P&L bridge month-over-month.
2. Accounting decomposes the drop: 40% from a COGS increase, 35% from higher discounting, 25% from ad-spend growth — pulling revenue/discount mix from Sales and spend from Marketing.
3. Sales attributes the discounting to a clearance push on category Y; Inventory confirms that push cut dead-stock value by 30%.
4. Answer to the CEO: *"Margin fell 3.2 points; roughly half is a deliberate, one-off clearance trade-off (dead stock down 30%), the rest is a COGS rise on supplier Z (Inventory has flagged the landed-cost jump) and CAC creep on Meta (Marketing has a reallocation proposal pending your approval)."*

### Scenario C — Fulfilment ripple (fully automatic, no human query)

1. Ecommerce Agent fulfils 34 orders; pushes tracking to Shopify; emits `order.fulfilled` × 34.
2. Sales Agent updates velocity views; notices SKU B crossed its velocity threshold.
3. Inventory Agent (subscribed to `order.placed` stream + Sales velocity) recomputes cover: SKU B now inside the reorder window → drafts a PO → emits approval request.
4. Accounting Agent logs the fulfilled revenue for recognition views and sees the pending PO commitment in the cash plan.
5. The CEO's next morning briefing reads: *"34 orders shipped (SLA 96%). SKU B is selling 2.1× its trailing rate; a reorder PO for 500 units (₹4.2L) awaits your approval; cash plan absorbs it with runway impact of 4 days."*

### Scenario D — Support smoke detector

1. Support Agent detects a ticket-theme spike: "broken on arrival" for SKU C, 11 tickets in 3 days → emits `ticket.theme_spike`.
2. Ecommerce Agent correlates: all 11 orders shipped in one batch via carrier Q; return rate on the batch is 4× baseline.
3. Inventory Agent checks the receiving lot; CRM Agent flags that two of the complainants are top-decile LTV customers.
4. Chief-of-Staff escalates one bundled alert: *"Probable damaged batch of SKU C (lot #, carrier Q). Recommend pausing fulfilment from that lot (Ecommerce action pending approval), proactive outreach to 2 VIP customers (CRM drafts ready)."*

## Collaboration rules

1. **No direct connector sharing.** An agent reaches another domain's data only via that agent's query surface or the shared snapshot — never by borrowing its connector credentials.
2. **Provenance survives hops.** When Marketing cites Sales data, the citation chain keeps the original source system and sync time.
3. **Loops terminate.** Orchestrated queries carry a hop budget; event handlers must not re-emit the event class they handled (cycle guard).
4. **Conflict rule:** when two agents disagree on a number (e.g., platform-attributed vs. sales-verified revenue), both figures are shown, labeled, with the discrepancy explained — never silently averaged.
5. **Sensitive-domain isolation:** HR individual-level data never enters cross-agent flows except as aggregates or where the requesting role is explicitly entitled (see [07 — Security](07-security-and-guardrails.md)).
