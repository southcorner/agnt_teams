# 04 — Architecture

## Stack at a glance

```
┌──────────────────────────────────────────────────────────────┐
│  Interface layer            Web dashboard · Chat · Approvals │
├──────────────────────────────────────────────────────────────┤
│  Orchestration              Chief-of-Staff agent (main       │
│  (Claude Agent SDK)         session) · 9 specialist          │
│                             subagents · scheduler            │
├──────────────────────────────────────────────────────────────┤
│  Collaboration fabric       Event bus · inter-agent query    │
│                             surfaces · shared snapshot       │
├──────────────────────────────────────────────────────────────┤
│  Connector layer (MCP)      odoo · zoho · shopify · meta-ads │
│                             google-ads · tally · quickbooks  │
│                             · email · shipping/carriers      │
├──────────────────────────────────────────────────────────────┤
│  Data layer                 Normalized snapshot store ·      │
│                             audit log · credential vault     │
└──────────────────────────────────────────────────────────────┘
```

## Claude Agent SDK as the foundation

Each business agent from [02 — Agent Roster](02-agent-roster.md) is a **subagent definition**: a system prompt encoding its domain expertise, report formats, and guardrails, plus a scoped tool allowlist. The **Chief-of-Staff agent is the main session** that owns user interaction and delegates to specialists.

Why this maps cleanly:

- **Subagents with scoped tools** give per-agent permission boundaries for free — the HR agent physically cannot call Shopify tools, because they're not in its allowlist.
- **MCP servers** are the natural shape for platform connectors: one server per platform, exposing typed tools, independently deployable and testable.
- **Sessions & context management** let long-running analyses and the daily briefing run headless (SDK cron-style invocation), while chat sessions stay interactive.
- **Hooks** implement the approval gate: any tool call classified as a write action is intercepted, queued for human approval in the dashboard, and only executed on approval (see [07 — Security](07-security-and-guardrails.md)).

### Agent definition anatomy (repeatable template)

Each agent is defined by a versioned config, not code:

```yaml
agent: sales
model: claude-sonnet-5           # per-agent model choice; orchestrator may run a stronger model
system_prompt: prompts/sales.md  # domain expertise, tone, report formats, citation rules
capabilities:                    # abstract interfaces, resolved to connectors at deploy time
  - order-source: shopify
  - inventory: zoho-inventory
  - accounting-ledger: tally     # read-only COGS access
query_surface:                   # what peers may ask of this agent
  - revenue_by(dimension, period)
  - sku_velocity(sku|category, period)
  - margin_by_product(period)
subscriptions: [order.placed, order.fulfilled, order.returned, stock.low, stock.overage]
publishes: [sales.target_risk, sales.velocity_anomaly]
writes: []                       # read-only in v1
schedules:
  - daily_summary: "0 6 * * *"
  - velocity_scan: "0 */4 * * *"
```

This makes adding an eleventh agent (or productizing per-company variants later) a configuration exercise.

## Connector layer: MCP servers + capability interfaces

**The core abstraction of the system.** Agents never name platforms; they name **capabilities**. A per-company deployment manifest binds capabilities to concrete MCP servers.

### Capability interfaces (v1)

| Capability | Contract (representative tools) | Candidate connectors |
|---|---|---|
| `accounting-ledger` | `get_pnl(period)`, `get_expenses(filter)`, `get_ar_aging()`, `get_ap_aging()`, `get_cash_balances()` | Tally, Zoho Books, QuickBooks, Odoo Accounting |
| `order-source` | `list_orders(filter)`, `get_order(id)`, `update_fulfilment(id, tracking)`, `get_products()` | Shopify, Odoo Sales, Zoho Inventory |
| `inventory` | `stock_levels(filter)`, `stock_moves(period)`, `set_stock(sku, qty, location)` | Odoo Inventory, Zoho Inventory, Shopify |
| `ads-platform` | `campaign_stats(period)`, `adset_breakdown()`, `update_budget(id, amount)` | Meta Ads, Google Ads |
| `hr-system` | `employees()`, `attendance(period)`, `leave_balances()`, `payroll_summary(period)` | Odoo HR, Zoho People |
| `crm` | `contacts(segment)`, `deals(stage)`, `update_field(id, field, value)` | Zoho CRM, Odoo CRM |
| `support-desk` | `tickets(filter)`, `reply(id, draft)`, `set_status(id)` | Zoho Desk, shared-inbox adapter |
| `fulfilment` | `create_shipment(order)`, `track(awb)`, `create_return(order)` | Carrier/aggregator APIs |
| `email-outbound` | `send(template, recipient, vars)` — always approval-gated | SMTP/Gmail/Zoho Mail |
| `purchasing` | `suppliers()`, `draft_po(lines)`, `po_status()` | Odoo Purchase, Zoho Inventory |

Rules:

- Each MCP server implements one or more capability contracts for one platform, normalizing that platform's quirks (auth, pagination, rate limits, currency/tax conventions) behind stable tool signatures.
- Contract conformance is tested per connector with a shared test suite — the same assertions run against the Tally and QuickBooks servers.
- Write tools are tagged `write:` in the contract; the hook layer keys approval-gating off that tag, so no connector can sneak an ungated write.

## Collaboration fabric

Implements the three mechanisms in [03 — Collaboration](03-collaboration.md):

1. **Orchestrated queries** — the Chief-of-Staff invokes specialist subagents; specialist-to-specialist requests are routed as sub-queries with hop budgets and full logging.
2. **Event bus** — lightweight persistent queue (v1: a simple DB-backed outbox/dispatcher; no Kafka until scale demands it). At-least-once delivery, idempotency keys on handlers, dead-letter list surfaced to the dashboard.
3. **Shared snapshot** — see data layer below.

## Data layer

### Normalized snapshot store

A small warehouse (v1: Postgres) holding periodically synced, normalized core entities:

- `products`, `orders`, `order_lines`, `customers`, `ledger_summaries`, `campaign_stats`, `employees_agg`, `stock_positions`
- Every row: `source_system`, `source_id`, `synced_at`.
- Sync jobs live inside each connector (incremental where the platform supports it; scheduled full refresh otherwise).
- Purpose: fast dashboard KPIs, consistent cross-agent joins, and cheap historical trend queries without hammering platform APIs.
- **Freshness policy per query class:** dashboard trends → snapshot; "right now" operational questions (cash today, order status) → live connector call. Agents state which they used.

### Audit log

Append-only record of: every user question, every agent/sub-agent invocation, every connector tool call (args + result digest), every event published/consumed, every approval decision. This is a product feature (CEO-visible activity feed), not just an ops artifact.

### Credential vault

Connector secrets (API keys, OAuth refresh tokens) stored encrypted, scoped per connector, never present in agent context windows — MCP servers hold their own credentials; agents only hold tool access.

## Scheduling layer

A cron-style scheduler triggers headless agent runs:

| Schedule | Run | Owner |
|---|---|---|
| Daily 06:00 | Executive briefing compilation | Chief-of-Staff |
| Daily 06:30 | Briefing delivery (dashboard + digest) | Chief-of-Staff |
| Hourly | Order-queue scan, tracking sync | Ecommerce |
| Every 4h | Velocity & stock-cover scan | Sales, Inventory |
| Daily | Spend/anomaly scans, SLA scans | Accounting, Marketing, Support |
| Weekly Mon | Deep brief, RFM re-segmentation, supplier scorecards | Chief-of-Staff, CRM, Inventory |
| Monthly | Month-end pack, compliance calendar roll | Accounting, Fin-Ops |

Scheduled runs use the same agents and permission gates as interactive ones — a scheduled job can *queue* an approval but never bypass one.

## Deployment shape (pilot)

- Single-tenant deployment for the pilot company: one orchestrator service, one process (or container) per MCP connector, Postgres, and the web app. Modest footprint — a single VM or small managed setup is sufficient.
- Configuration-driven binding (the deployment manifest) is the productization seam: multi-tenant later means many manifests, not new code (see [08 — Roadmap](08-roadmap.md)).

## Technology defaults (v1)

| Concern | Default | Notes |
|---|---|---|
| Agent runtime | Claude Agent SDK (TypeScript) | subagents, MCP, hooks, sessions |
| Models | Sonnet-class for specialists; stronger model for Chief-of-Staff fusion/briefings | per-agent override in config |
| Connectors | MCP servers (TypeScript), one repo package each | shared contract test suite |
| Snapshot store & event outbox | Postgres | one dependency covers both |
| Web app | Next.js/React dashboard + chat, server routes calling the orchestrator | see [05 — Interface](05-interface.md) |
| Secrets | environment-injected vault (e.g., Doppler/1Password/SOPS) | never in repo or prompts |
