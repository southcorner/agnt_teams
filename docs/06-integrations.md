# 06 — Integrations

One MCP server per platform, each implementing one or more of the capability contracts defined in [04 — Architecture](04-architecture.md). This document specifies each connector: auth, entities pulled, writes supported, operational notes, and consuming agents.

**Build order is driven by the pilot company's actual stack** — confirm which of these the pilot runs before Phase 2 and build those first. Everything else stays specced-but-unbuilt until needed.

## Connector matrix

| Connector | Capabilities implemented | Consumed by |
|---|---|---|
| Shopify | order-source, inventory (partial), payments (read) | Ecommerce, Sales, CRM, Inventory |
| Meta Ads | ads-platform | Marketing |
| Google Ads | ads-platform | Marketing |
| Odoo | hr-system, accounting-ledger, inventory, purchasing, crm, order-source | HR, Accounting, Inventory, Sales, CRM |
| Zoho suite | crm (Zoho CRM), accounting-ledger (Books), hr-system (People), inventory/purchasing (Inventory), support-desk (Desk) | CRM, Accounting, HR, Inventory, Support |
| Tally | accounting-ledger | Accounting, Fin-Ops |
| QuickBooks | accounting-ledger | Accounting, Fin-Ops |
| Shipping/carrier | fulfilment | Ecommerce |
| Email | email-outbound | HR, Accounting, CRM, Fin-Ops |

## Shopify

- **Auth:** Admin API custom-app access token (per store); GraphQL Admin API preferred over REST (REST is legacy).
- **Entities pulled:** orders (+ line items, fulfillments, refunds, transactions), products & variants, inventory levels, customers, payouts/settlement (read).
- **Writes:** `fulfillmentCreateV2` / tracking-info updates (Ecommerce agent's core write), inventory-level adjustments (approval-gated), order notes/tags. No product writes in v1.
- **Sync:** webhooks for `orders/*`, `fulfillments/*`, `refunds/*` (near-real-time into the event bus) + scheduled backfill reconciliation. Cost-based GraphQL rate limiting — bulk operations API for historical backfills.
- **Notes:** multi-location inventory must be modeled from day one; refund objects, not order status, are the source of truth for refund amounts.

## Meta Ads

- **Auth:** Meta Business app + system-user token (long-lived), `ads_read` in v1 (`ads_management` deferred to the write phase).
- **Entities pulled:** campaigns/ad sets/ads hierarchy, daily insights (spend, impressions, clicks, CTR, CPM, purchases + attributed revenue), creative metadata, frequency.
- **Writes (later phase, approval-gated):** budget updates, pause/resume.
- **Sync:** daily insight pulls with 28-day lookback re-pull (attribution windows restate history — snapshots must be upserts, not append-only).
- **Notes:** platform-attributed revenue is stored as `platform_claimed`; the Marketing agent always pairs it with sales-verified figures ([03 — Collaboration](03-collaboration.md) conflict rule).

## Google Ads

- **Auth:** OAuth2 + developer token; Google Ads API (GAQL).
- **Entities pulled:** campaign/ad-group/ad performance, search terms, conversion actions, budgets, quality signals.
- **Writes (later phase, approval-gated):** budget updates, campaign pause.
- **Sync:** daily GAQL pulls; same restatement-aware upsert policy as Meta.
- **Notes:** conversions restate for up to 30 days; currency and timezone are account-level settings that must be normalized in the snapshot.

## Odoo

- **Auth:** XML-RPC/JSON-RPC with a dedicated integration user (record-level ACLs apply automatically), or REST via OCA modules where installed.
- **Entities pulled:** per installed module — employees/attendance/leave (hr), invoices/bills/journal entries/payments (account), stock quants & moves (stock), POs & suppliers (purchase), leads/opportunities (crm), sale orders (sale).
- **Writes (approval-gated):** leave-status updates, PO draft creation (`purchase.order` in draft state), CRM field updates.
- **Sync:** incremental on `write_date`; scheduled full reconciliation weekly.
- **Notes:** one Odoo connector can satisfy five capabilities at once — for an Odoo-centric pilot this is the highest-leverage connector to build first. Version differences (14–17) isolated behind the contract.

## Zoho suite

- **Auth:** single Zoho OAuth2 client covers Books, People, CRM, Inventory, Desk (scoped per product); region-specific API domains (`.in`, `.com`, `.eu`).
- **Entities pulled:** Books — chart of accounts, invoices, bills, expenses, banking; People — employees, attendance, leave; CRM — contacts, deals, activities; Inventory — items, stock, POs, sales orders; Desk — tickets, threads, CSAT.
- **Writes (approval-gated):** CRM field updates, Desk ticket replies/status, Inventory PO drafts, People leave actions.
- **Sync:** modified-time incremental pulls; per-product rate limits (Books is the tightest — batch and cache).
- **Notes:** treat each Zoho product as its own capability implementation sharing one auth layer; a company may use Books without People, etc.

## Tally

- **Auth/transport:** TallyPrime on the company LAN — XML over the HTTP gateway (port 9000), or a sync agent that exports to the snapshot store on schedule. **This connector requires an on-premise bridge**; it is the architectural outlier and must not leak its awkwardness past the capability contract.
- **Entities pulled:** ledgers & groups, vouchers (sales, purchase, payment, receipt, journal), trial balance, P&L, balance sheet, outstanding receivables/payables, stock items (if inventory maintained in Tally).
- **Writes:** none in v1 (voucher creation is technically possible, deliberately out of scope).
- **Sync:** scheduled pulls (e.g., every 30–60 min during business hours) via the bridge; the `accounting-ledger` capability marks Tally-backed data as snapshot-freshness only — no live queries.
- **Notes:** Tally must be running for the gateway to respond; the bridge needs health monitoring surfaced in the admin area. Company/financial-year selection is part of connector config.

## QuickBooks (Online)

- **Auth:** OAuth2 (Intuit developer app), per-company realm ID.
- **Entities pulled:** chart of accounts, invoices, bills, expenses, payments, P&L / balance-sheet report endpoints, AR/AP aging reports.
- **Writes:** none in v1 (invoice-reminder emails are sent via the email connector, not by writing to QBO).
- **Sync:** Change Data Capture endpoint for incremental sync; webhooks for entity-change notifications.
- **Notes:** report endpoints return presentation-shaped JSON that needs flattening into the snapshot schema; sandbox realm available for contract tests.

## Shipping / carrier connector

- **Auth:** per-provider API keys (aggregators like Shiprocket give one integration across many carriers — preferred for the pilot; direct carrier APIs added as needed).
- **Operations:** `create_shipment` (manifest + AWB + label), `track(awb)` (normalized status taxonomy: created / picked / in-transit / out-for-delivery / delivered / NDR / RTO-initiated / RTO-delivered), `create_return`.
- **Sync:** webhook status pushes where supported; polling fallback. Status changes feed the Ecommerce agent's tracking-sync automation and the event bus.
- **Notes:** the normalized status taxonomy is the contract; every provider's zoo of status codes maps into it once, inside the connector.

## Email connector

- **Auth:** SMTP credentials or Gmail/Zoho Mail OAuth; a single shared connector used by all agents.
- **Operations:** `send(template, recipient, vars)` — templated only, no free-form raw sends; template library versioned in the repo.
- **Guardrails:** every send is a `write:` tool → always approval-gated (or covered by an explicit always-allow rule per template class, e.g., birthday greetings). Recipient allowlisting by domain for employee emails. Full send log in the audit trail.

## Cross-cutting connector standards

1. **Contract tests:** every connector passes the shared capability test suite (same assertions against Tally and QuickBooks for `accounting-ledger`).
2. **Normalization at the edge:** currency, timezone, tax treatment, and status taxonomies are normalized inside the connector — agents never see platform-specific enums.
3. **Rate-limit discipline:** each connector self-throttles and reports headroom to the admin dashboard; agents never retry-storm a platform.
4. **Error surfacing:** connector failures degrade gracefully — agents answer from the snapshot with an explicit staleness warning rather than failing silently or hallucinating.
5. **Credentials:** held by the connector process only (vault-injected), never in agent context ([07 — Security](07-security-and-guardrails.md)).
