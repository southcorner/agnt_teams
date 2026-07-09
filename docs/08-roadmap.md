# 08 — Roadmap

Six phases, each shippable and useful on its own. Built for one pilot company first ([01 — Vision](01-vision-and-overview.md)); productization is the last phase, and every earlier phase is built with that seam in mind (capability interfaces, config-driven agents, deployment manifests).

## Phase 1 — Feature definition ✅ (this repo, current state)

- This documentation set: vision, roster, collaboration model, architecture, interface, integrations, security, roadmap.
- **Exit criteria:** stakeholder sign-off on the agent roster and v1 scope; pilot company's actual platform stack confirmed (which determines Phase 2 connector picks).

## Phase 2 — Connector layer + first two agents (pilot MVP) 🔨 in progress

**Goal:** the CEO asks real questions about real data and gets sourced answers.

**Decisions taken (July 2026):** pilot stack is **Zoho Books (accounting) + Zoho Inventory (orders/sales)**; development runs **mock-first** — the mock connector implements the same capability contracts (`accounting-ledger`, `order-source`, `inventory`) over deterministic fixture data, so real Zoho credentials swap in later with zero agent changes. Chat interface: simple web chat.

**Built so far** (in this repo, `src/`):
- ✅ Claude Agent SDK orchestrator (Chief-of-Staff) with parallel delegation and answer fusion.
- ✅ **Sales Agent + Accounting Agent** (read-only) with scoped tool access — the flagship expense-vs-sales P&L collaboration works.
- ✅ Mock Zoho Books + Zoho Inventory connectors as in-process MCP servers (P&L, expenses, AR/AP aging, cash position, orders, sales summaries, stock health, SKU velocity).
- ✅ Web chat (`npm run dev`) with live activity feed and citations; CLI (`npm run ask`).
- ✅ Append-only JSONL audit log of every tool call and delegation (SDK hooks).

**Remaining in Phase 2:**
- Real Zoho connector (OAuth, live API) implementing the same tool contracts + contract test suite validating mock and real against the same assertions.
- Snapshot store (defer Postgres until the real connector lands; fixture data doesn't need it).
- **Exit criteria:** daily use by the CEO for sales and finance questions; answer accuracy validated against manual reports for one full month-end.

## Phase 3 — Swarm mechanics + next agents 🔨 in progress

**Goal:** agents collaborate; automation begins (gated).

**Built (July 2026, mock-first like Phase 2):**
- ✅ **Write-action approval gate** — write tools route through the SDK permission callback into an approval card (chat UI or CLI); only an explicit human "approve" executes them. Rejections feed the reason back to the agent; unattended requests time out to DENY; every decision audit-logged. Shipped *before* the first write agent, as planned.
- ✅ **Ecommerce Agent** (first write-capable): fulfilment queue with SLA flags, `create_shipment` + `mark_delivered` (approval-gated), persisted shipment state, `order.fulfilled`/`order.delivered` events to Sales + Accounting.
- ✅ **Marketing Agent** with sales-verified attribution: mock Meta/Google connector with deliberately optimistic platform-claimed revenue; the agent cross-checks claims against actual channel revenue (verified ~24% inflation in testing), flags double-counting and creative fatigue.
- ✅ **Event bus** (Phase 3 form: JSONL append log + `get_recent_events` tool; Postgres outbox deferred until real connectors land).
- ✅ Flagship collaborations verified live: Accounting↔Sales (P&L), Marketing↔Sales (attribution), Ecommerce→Sales+Accounting (fulfilment events).

**Remaining in Phase 3:** event *subscriptions* (agents reacting to events, Scenario C's automatic reorder chain) — currently events are published and readable but nothing runs on schedule until Phase 5's scheduler.
- **Exit criteria:** one month of gated automated fulfilment updates with zero unauthorized writes; at least one cross-agent insight adopted as a business decision.

## Phase 4 — Dashboard + remaining roster

**Goal:** the full product surface and the full team.

- Web dashboard: executive home, agent pages, alert feed, full approval queue, admin area ([05 — Interface](05-interface.md)).
- **Inventory & Procurement, CRM, HR agents** (HR includes the first outbound-email automations, template-gated).
- Role-based access for department heads.
- **Exit criteria:** the dashboard replaces the pilot company's manual weekly reporting ritual; department heads active as users.

## Phase 5 — Proactive layer + long-tail agents 🔨 in progress (built ahead of Phase 4)

**Goal:** the swarm works while nobody's asking.

**Built (July 2026, mock-first; Phase 4 dashboard intentionally deferred — chat-first):**
- ✅ **Scheduler** (node-cron): daily executive briefing 06:30, stock scan every 4h, spend+compliance scan daily, ops scan (fulfilment SLA + tickets) hourly. All scheduled runs use a **read-only gate** — they observe and alert, never write.
- ✅ **Customer Support agent** + mock support-desk connector (themes, spikes, SLA, CSAT, rep stats; replies approval-gated and never always-allowable) and **Finance-Ops/Compliance agent** + mock connector (statutory calendar, contract register, reconciliation exceptions). Roster: 7 agents live.
- ✅ **Alert pipeline**: scans publish data-cited alerts to the bus; Chief-of-Staff triages/dedupes/bundles them in the briefing; alert chips in the chat UI (click → drill in). Verified live: caught the planted BAG-710 quality spike and correlated it with the fulfilment SLA cluster across two agents.
- ✅ **Standing always-allow rules** with policy log (`data/policy.json`, `/api/policies`): "Always allow" on the approval card auto-approves that action class going forward; hardcoded never-allowable classes (outbound customer replies); every rule and auto-approval audit-logged.
- ✅ **Evaluation harness** (`npm run eval`): golden Q&A vs fixture-computed ground truth (revenue, AR, overstock, filings) — 4/4 passing, revenue/AR exact to the rupee.

**Remaining in Phase 5:** digest channels (email/WhatsApp — needs channel credentials), weekly deep brief, injection-resistance test suite.
- **Exit criteria:** briefing accuracy trusted enough that it opens the CEO's day; ≥3 cross-agent insights/month driving decisions (the [vision success criteria](01-vision-and-overview.md)).

## Phase 6 — Productization

**Goal:** from one company to many.

- Multi-tenant deployment manifests (per-company capability→connector bindings); tenant isolation of snapshot stores, credentials, audit logs.
- Onboarding flow: connect-your-stack wizard, capability auto-detection, agent enablement per subscription tier.
- Remaining connector build-out (whichever of Odoo/Zoho/Tally/QuickBooks the pilot didn't need).
- Pricing/tier definition (per-agent or bundles), white-label option for agencies.
- **Exit criteria:** second and third companies onboarded without code changes — configuration only.

## Sequencing rationale

- **Analysts before automators:** read-only agents build trust and validate data plumbing before anything writes.
- **Approval gate before first write:** the governance layer (Phase 3) ships in the same phase as, and ahead of, the first write-capable agent.
- **Connectors follow the pilot, not the matrix:** the [integrations doc](06-integrations.md) specs seven platforms; only the pilot's stack gets built early. The capability contracts keep the rest cheap to add when a real company needs them.
- **Dashboard after the data is trusted:** a beautiful dashboard over unvalidated numbers destroys credibility; chat-first MVP lets accuracy be proven cheaply.

## Open questions to resolve before Phase 2

1. **Pilot company stack confirmation:** which ERP/accounting/storefront/ads/shipping systems does the pilot actually run? (Determines the first connectors.)
2. **Pilot domain priority:** confirm Sales + Accounting as the first two agents, or swap based on the pilot's most acute pain.
3. **Hosting:** company VM vs. managed cloud for the pilot deployment (Tally, if present, forces an on-prem bridge component either way).
4. **Model budget:** per-agent model tiering and expected monthly token spend envelope.
5. **Data residency/compliance constraints** the pilot company carries (affects hosting and PII handling defaults).
