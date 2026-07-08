# 02 — Agent Roster

Ten agents. Six core domain agents, three supporting domain agents, and one orchestrator. Every agent section follows the same template:

> **Purpose · Data sources · Questions it answers · Automations · Proactive alerts · KPIs surfaced · Collaborations · Permissions**

Connector names in *Data sources* refer to the capability interfaces defined in [04 — Architecture](04-architecture.md) and the platform connectors in [06 — Integrations](06-integrations.md).

---

## 1. HR Agent

**Purpose:** The always-on HR manager — employee data, attendance, leave, payroll visibility, and routine employee communications, with performance context pulled from the rest of the swarm.

**Data sources:** `hr-system` capability (Odoo HR / Zoho People), `email-outbound`, `calendar`, Sales Agent (rep performance), Accounting Agent (payroll cost).

**Questions it answers:**
- "Who was absent this week, and who's trending on late arrivals?"
- "What's our current headcount by department, and how has it changed this quarter?"
- "How much leave balance does [employee] have?"
- "What is payroll costing us per department per month?"
- "How are the sales reps performing against their targets?" (via Sales Agent)
- "Who joined in the last 90 days and how is their onboarding checklist tracking?"

**Automations:**
- Onboarding email sequences (welcome, document collection, policy pack, IT setup checklist).
- Birthday / work-anniversary greetings.
- Leave-approval workflow: notify approver, chase pending approvals, confirm to employee.
- Policy and holiday-calendar reminders.
- Offboarding checklist kickoff (access revocation reminders, exit-interview scheduling).
- Attendance-regularization nudges ("you have 3 missing punches this month").

**Proactive alerts:**
- Attendance anomalies: repeated late arrivals, unexplained absences, unusual overtime.
- Attrition-risk signals: leave-pattern shifts, sustained performance dips, tenure milestones in high-churn bands.
- Contract/probation end dates approaching; document expiries (visas, certifications).
- Payroll cost spike vs. prior months.

**KPIs surfaced:** headcount & headcount trend, attrition rate, absenteeism %, average leave utilization, payroll cost per department, time-to-fill open roles, onboarding completion rate.

**Collaborations:** pulls rep-wise revenue and target attainment from **Sales Agent** for performance reviews; provides payroll cost lines to **Accounting Agent**; receives SLA/CSAT stats per support rep from **Customer Support Agent**.

**Permissions:** read on HR system and attendance; **write (approval-gated):** outbound employee emails, leave-status updates. Payroll data is read-only, visible only to CEO/HR-head roles (see [07 — Security](07-security-and-guardrails.md)).

---

## 2. Accounting Agent

**Purpose:** The financial analyst — real-time visibility into expenses, cashflow, receivables/payables, and P&L, with anomaly detection and cross-referencing against sales.

**Data sources:** `accounting-ledger` capability (Tally / Zoho Books / QuickBooks / Odoo Accounting), `bank-feed` (where available), Sales Agent (revenue), Marketing Agent (ad spend), HR Agent (payroll cost).

**Questions it answers:**
- "What did we spend last month, broken down by category, and what changed vs. the month before?"
- "What's our cash position and runway at current burn?"
- "Who owes us money and how overdue are they?" (AR aging)
- "What do we owe and when is it due?" (AP aging)
- "Was Q2 profitable? Walk me through the P&L."
- "How does actual spend compare to budget by department?"
- "What's our gross margin trend by product line?" (via Sales Agent)

**Automations:**
- Month-end summary pack compilation (P&L, cashflow statement, AR/AP aging, budget variance).
- Payment-reminder drafts for overdue receivables (approval-gated before sending).
- Recurring-expense categorization suggestions for uncategorized ledger entries.
- GST/tax deadline reminder sequence (with Finance-Ops Agent).

**Proactive alerts:**
- Spend anomaly: category or vendor spend deviating beyond configured thresholds from trailing average.
- Cash-runway warning when projected runway drops below configured floor.
- Large or duplicate payments; new vendors above a spend threshold.
- Receivable crossing aging buckets (30/60/90 days).
- Budget line exceeding X% of allocation before period end.

**KPIs surfaced:** cash balance & runway, monthly burn, revenue vs. expense trend, gross/net margin, AR & AP aging totals, DSO/DPO, budget variance by department, expense mix by category.

**Collaborations:** pulls revenue and COGS from **Sales Agent** for P&L and margin analysis (expense vs. sales); pulls ad spend from **Marketing Agent** for true CAC and marketing-ROI lines; receives `order.fulfilled` / `order.refunded` events from **Ecommerce Agent** for revenue recognition views; feeds cost data to **Chief-of-Staff** briefings.

**Permissions:** read on ledger and bank feeds; **write (approval-gated):** payment-reminder emails, draft journal-entry suggestions (never auto-posted). No payment initiation in any phase of v1.

---

## 3. Sales Agent

**Purpose:** The sales analyst — a single truthful view of revenue, stock, cost, and velocity across channels, with forecasting and target tracking.

**Data sources:** `order-source` capability (Shopify / Odoo Sales / Zoho Inventory), `inventory` capability, `accounting-ledger` (COGS), CRM Agent (pipeline), Inventory & Procurement Agent (stock/lead times).

**Questions it answers:**
- "What did we sell today / this week / this month, by product, channel, region, and rep?"
- "Which SKUs are moving fastest, and which are dead stock?"
- "What's the margin on each product line after COGS?"
- "Are we on track to hit this quarter's target?"
- "What's the sales forecast for next month based on current velocity and seasonality?"
- "What's the price-realization: are discounts eating our margin?"

**Automations:**
- Daily/weekly sales summary compilation for the executive briefing.
- Target-attainment scorecards per rep/channel, refreshed automatically.
- Dead-stock report generation with markdown/clearance suggestions.

**Proactive alerts:**
- Revenue pacing behind target beyond configured tolerance.
- Sudden velocity change on a SKU (spike or collapse) vs. trailing average.
- Stock-out risk on fast movers (with Inventory Agent); overstock aging on slow movers.
- Margin erosion: discount rate or COGS shift pushing a product below margin floor.

**KPIs surfaced:** revenue (by product/channel/region/rep), units sold, AOV, sell-through rate, stock cover in days, gross margin by product line, discount rate, target attainment %, forecast vs. actual accuracy.

**Collaborations:** supplies revenue/product data to **Marketing Agent** (campaign suggestions, attribution), **Accounting Agent** (P&L), **HR Agent** (rep performance); consumes fulfilment events from **Ecommerce Agent**; consumes stock and lead-time data from **Inventory & Procurement Agent**; consumes pipeline data from **CRM Agent** for forecast blending.

**Permissions:** read-only in v1. Later phases may add approval-gated price-list or discount-rule suggestions pushed to the storefront.

---

## 4. Marketing Agent

**Purpose:** The performance-marketing analyst — unified view over ad platforms, tied back to actual sales, producing spend recommendations rather than platform-reported vanity metrics.

**Data sources:** `ads-platform` capability (Meta Ads, Google Ads), `web-analytics` (GA4, optional), Sales Agent (revenue, stock), CRM Agent (customer LTV, segments).

**Questions it answers:**
- "How are the campaigns performing this week — spend, ROAS, CAC, CTR?"
- "Which campaigns are actually driving revenue (vs. platform-attributed revenue)?"
- "Where should next month's budget go?"
- "Which creatives are fatiguing?"
- "What products should we push right now?" (cross-referencing Sales: high-margin fast movers, or overstocked items needing clearance)
- "What's our blended CAC, and what's CAC by channel?"

**Automations:**
- Weekly campaign performance digest with spend pacing vs. budget.
- Campaign-suggestion briefs: product, audience, angle, budget — grounded in sales and stock data (e.g., "SKU X is overstocked with 120 days cover; propose clearance campaign").
- Budget-reallocation proposals across campaigns/platforms (recommendation only; execution approval-gated and phase-2+).
- UTM/naming-convention hygiene checks on new campaigns.

**Proactive alerts:**
- ROAS or CAC crossing thresholds on any active campaign.
- Spend pacing anomaly: campaign overspending/underspending vs. plan.
- Creative fatigue: frequency up + CTR down over rolling window.
- True-attribution divergence: platform-claimed revenue diverging from actual sales lift.

**KPIs surfaced:** spend by platform/campaign, ROAS (platform-reported *and* sales-verified), blended CAC & CAC by channel, CTR/CPM/CPC trends, new-vs-returning customer revenue share, campaign contribution to total revenue.

**Collaborations:** the flagship cross-agent loop — reads **Sales Agent** data for revenue attribution and campaign suggestions; reads **Inventory & Procurement Agent** stock positions for clearance-campaign proposals; reads **CRM Agent** LTV/segments to judge acquisition quality (not just volume); reports spend to **Accounting Agent**.

**Permissions:** read on ad platforms in v1. **Write (approval-gated, later phase):** pause/adjust campaign budgets.

---

## 5. CRM Agent

**Purpose:** The customer strategist — turns raw customer data into "focus here, not there" decisions backed by metrics.

**Data sources:** `crm` capability (Zoho CRM / Odoo CRM), `order-source` (purchase history), Customer Support Agent (ticket themes), Ecommerce Agent (order/refund events).

**Questions it answers:**
- "Segment our customers — who are the whales, the loyal core, the one-timers, the at-risk?"(RFM)
- "What's the LTV by segment / acquisition channel / first product purchased?"
- "Which customers are showing churn risk right now?"
- "Which leads in the pipeline deserve attention this week, and which are stale?"
- "What drives repeat purchase — which first-order products correlate with second orders?"
- "Where should the team focus: acquiring new customers or reactivating lapsed ones?" — with expected-value math for each.

**Automations:**
- Automatic RFM re-segmentation on schedule; segment-membership change reports.
- Win-back / reactivation email drafts for lapsed high-value customers (approval-gated).
- Follow-up nudges for sales team on stale pipeline deals.
- Lead-scoring refresh and pipeline-hygiene reports (dupes, missing fields, dead deals).

**Proactive alerts:**
- High-value customer showing churn signals (order gap exceeding personal cadence, support complaints, refund).
- Pipeline health: conversion rate drop, stage-time inflation, pipeline coverage below target multiple.
- Segment shifts: loyal-core shrinkage, one-timer share growth.

**KPIs surfaced:** customer count by RFM segment, LTV by segment/channel, churn rate & at-risk count, repeat-purchase rate, average order gap, pipeline value/coverage/conversion by stage, NPS/CSAT (via Support Agent).

**Collaborations:** consumes purchase events from **Ecommerce Agent** and order history from **Sales Agent**; consumes complaint themes from **Customer Support Agent** as churn features; supplies LTV/segment data to **Marketing Agent** (acquisition quality) and focus recommendations to **Chief-of-Staff** briefings.

**Permissions:** read on CRM and order history; **write (approval-gated):** CRM field updates (scores, tags, segments), outbound win-back email drafts.

---

## 6. Ecommerce Agent

**Purpose:** The store operations manager — moves orders from placed to delivered, keeps the platform updated, handles exceptions, and tells the rest of the swarm what happened.

**Data sources:** `order-source` capability (Shopify), `fulfilment/shipping` capability (carrier/aggregator APIs — e.g., Shiprocket/Delhivery-class), `inventory` capability, `payments` (gateway settlement data, read-only).

**Questions it answers:**
- "What's in the order queue right now — unfulfilled, packed, shipped, delivered, stuck?"
- "Which shipments are delayed or in NDR/RTO?"
- "What's our fulfilment SLA this week — order-to-ship time, ship-to-deliver time?"
- "What's the return/refund rate by product, and why are things coming back?"
- "Are storefront stock levels in sync with actual inventory?"

**Automations (the most write-heavy agent):**
- Order-processing pipeline: validate order → check stock → create shipment/manifest with carrier → **push tracking number and fulfilment status back to the platform** → customer notification.
- Tracking-status sync: poll/receive carrier updates, update the platform, flag exceptions.
- **Event emission to the swarm:** `order.fulfilled`, `order.delivered`, `order.returned`, `order.refunded` events notify **Sales Agent** (velocity/stock views) and **Accounting Agent** (revenue recognition, refund lines) automatically — as specified in [03 — Collaboration](03-collaboration.md).
- Returns/refunds workflow: intake reason, generate return label, track reverse pickup, refund recommendation (refund execution approval-gated).
- NDR/RTO management: retry-attempt scheduling, address-confirmation outreach drafts, RTO cost roll-up.
- Inventory sync alerts and (approval-gated) stock-level corrections on the storefront.

**Proactive alerts:**
- Order stuck in a stage beyond SLA (unfulfilled > X hours, in-transit > Y days).
- NDR/RTO rate spike by region/carrier/product.
- Return-rate spike on a specific SKU (possible quality issue — also routed to Support Agent).
- Stock mismatch between platform and inventory system.
- Payment-settlement discrepancies vs. platform order totals.

**KPIs surfaced:** orders/day, fulfilment SLA (order→ship, ship→deliver), open-exception count, NDR/RTO rate & cost, return/refund rate by product, carrier performance comparison, stock-sync accuracy.

**Collaborations:** emits fulfilment/refund events to **Sales** and **Accounting** agents (the user-specified flow); shares return reasons with **CRM** and **Customer Support** agents; coordinates stock with **Inventory & Procurement Agent**.

**Permissions:** read on orders/inventory/payments; **write (approval-gated per action class):** fulfilment creation, tracking updates to platform, customer shipping notifications, return labels. Refund execution always requires explicit human approval.

---

## 7. Chief-of-Staff Agent (Orchestrator)

**Purpose:** The CEO's right hand and the swarm's router — one entry point for any question, cross-domain reasoning, executive briefings, and goal tracking.

**Data sources:** all other agents (it holds no direct connectors); company OKR/goal definitions; alert stream from the event bus.

**Questions it answers:**
- Anything — it decomposes the question and routes to specialists: *"Why did margin drop last month?"* → Accounting (expense lines) + Sales (discounting, mix shift) + Marketing (CAC creep) → fused, sourced answer.
- "Give me the Monday briefing."
- "How are we tracking against this quarter's OKRs?"
- "What needs my decision today?" (open approval queue + high-severity alerts)

**Automations:**
- **Daily executive briefing:** yesterday's sales, cash position, order-queue health, active alerts, top 3 things needing attention — compiled from all agents on schedule.
- **Weekly deep brief:** trends, cross-domain insights, OKR progress, decisions pending.
- Alert triage: dedupe, severity-rank, and bundle alerts from all agents so the CEO sees a curated feed, not a firehose.
- Meeting-prep packs on request ("brief me for the bank meeting: cash, growth, receivables").

**Proactive alerts:** escalation-only — it forwards specialist alerts that cross CEO-visibility thresholds and adds cross-domain context (e.g., attaches Marketing's overspend alert to Accounting's cash-runway warning).

**KPIs surfaced:** the executive scorecard — revenue, cash, margin, order health, CAC/ROAS, headcount, top alerts — each linking down into the owning agent's detail view.

**Collaborations:** orchestrates everyone; owns the briefing format; is the default chat recipient in the [interface](05-interface.md).

**Permissions:** no direct system writes ever — it acts only by delegating to specialists, whose own permission gates apply.

---

## 8. Inventory & Procurement Agent

**Purpose:** The supply-side manager — right stock, right time, right cost.

**Data sources:** `inventory` capability (Odoo Inventory / Zoho Inventory), `purchasing` (POs, supplier master), Sales Agent (velocity, forecast), Ecommerce Agent (returns re-entering stock).

**Questions it answers:**
- "What do we need to reorder this week, and how much?"
- "Which suppliers are slipping on lead times?"
- "What's our landed cost per SKU including freight and duties?"
- "How much cash is locked in stock, and how old is it?" (stock-ageing)
- "If the forecast holds, when do we stock out of each fast mover?"

**Automations:**
- Reorder-point monitoring with EOQ-style suggested order quantities from velocity + lead time.
- **Purchase-order drafting** (approval-gated) with supplier, quantity, expected cost pre-filled.
- Supplier scorecards: lead-time reliability, fill rate, price variance.
- Landed-cost computation per receipt (freight, duty, handling allocation).
- Stock-ageing and dead-stock reports (with Sales Agent's clearance suggestions).

**Proactive alerts:** stock-out risk within lead-time window; supplier delivery slipping; PO pending approval beyond X days; stock-ageing threshold crossings; landed-cost jump on a SKU.

**KPIs surfaced:** stock cover by SKU class, inventory value & turnover ratio, dead-stock value, supplier OTIF %, average lead time by supplier, landed cost trends.

**Collaborations:** consumes **Sales Agent** velocity/forecast for reorder math; feeds stock positions to **Sales**, **Marketing** (clearance campaigns), and **Ecommerce** (sync) agents; PO values flow to **Accounting Agent** for cash planning.

**Permissions:** read on inventory/purchasing; **write (approval-gated):** PO drafts. PO submission to supplier always requires human approval.

---

## 9. Customer Support Agent

**Purpose:** The support desk manager — triage, drafting, SLA watching, and turning complaint noise into structured insight for the rest of the swarm.

**Data sources:** `support-desk` capability (Zoho Desk / shared inbox / storefront contact channel), Ecommerce Agent (order context for tickets), CRM Agent (customer value context).

**Questions it answers:**
- "What's in the queue, and what's about to breach SLA?"
- "What are customers complaining about this month, ranked by theme?"
- "Which products generate the most tickets per unit sold?"
- "How is each support rep performing — volume, resolution time, CSAT?"

**Automations:**
- Ticket triage: classify, prioritize (customer value from CRM Agent weighs in), route.
- Response drafting with order context pulled from the Ecommerce Agent (agent drafts, human sends — or auto-send for whitelisted templated classes like tracking-status replies).
- SLA-breach escalation chains.
- Weekly complaint-theme digest with product/process attribution.

**Proactive alerts:** SLA breaches imminent; ticket-volume spike (often the first smoke of a fulfilment or quality problem); repeated complaints on one SKU/order batch; negative-sentiment surge from a high-value segment.

**KPIs surfaced:** open tickets & aging, first-response and resolution times, SLA compliance %, CSAT, tickets per 100 orders, complaint-theme distribution, rep leaderboard.

**Collaborations:** pulls order context from **Ecommerce Agent**; sends complaint themes to **CRM Agent** (churn features) and quality signals to **Sales/Inventory** agents; rep stats to **HR Agent**.

**Permissions:** read on support desk and order context; **write (approval-gated / whitelist-templated):** ticket replies, status changes, escalations.

---

## 10. Finance-Ops / Compliance Agent

**Purpose:** The compliance calendar-keeper and back-office assistant — nothing statutory gets missed, nothing contractual lapses silently.

**Data sources:** `accounting-ledger` capability, compliance calendar definitions (GST, TDS, PF/ESI, ROC filings, or jurisdiction equivalents), document store, vendor-contract register.

**Questions it answers:**
- "What filings are due in the next 30 days and what's their preparation status?"
- "Are we reconciled — bank vs. books — and what's unmatched?"
- "Which vendor contracts renew this quarter, and at what cost?"
- "What documents are we still missing for the audit / for this filing?"

**Automations:**
- Statutory calendar with preparation-lead-time reminders (e.g., GST data-pull reminder 5 days before filing date).
- Document-collection chase sequences (to accountant, vendors, employees) — approval-gated outbound.
- Bank-reconciliation assistance: match suggestions for unmatched entries, exception lists.
- Vendor-contract renewal pipeline with cost-comparison prompts before auto-renewal dates.

**Proactive alerts:** filing deadline approaching without prepared data; reconciliation exceptions above threshold; contract auto-renewal within notice window; missing statutory documents.

**KPIs surfaced:** compliance-calendar status (on-track/at-risk/overdue), reconciliation match rate, open exceptions, contracts by renewal quarter and value.

**Collaborations:** works hand-in-glove with **Accounting Agent** (shared ledger, deadline reminders); pulls employee statutory data via **HR Agent**; surfaces compliance risks into **Chief-of-Staff** briefings.

**Permissions:** read on ledger, contracts, document store; **write (approval-gated):** reminder emails, calendar entries. Never files anything itself in v1.

---

## Roster summary

| # | Agent | Primary capability interfaces | Write actions (all approval-gated) | Heaviest collaborations |
|---|---|---|---|---|
| 1 | HR | hr-system, email-outbound | employee emails, leave updates | Sales, Accounting, Support |
| 2 | Accounting | accounting-ledger, bank-feed | AR reminder emails | Sales, Marketing, Ecommerce |
| 3 | Sales | order-source, inventory | — (read-only v1) | Marketing, Accounting, Inventory |
| 4 | Marketing | ads-platform, web-analytics | budget changes (later phase) | Sales, Inventory, CRM |
| 5 | CRM | crm, order-source | field updates, win-back drafts | Ecommerce, Support, Marketing |
| 6 | Ecommerce | order-source, fulfilment, inventory | fulfilment, tracking, notifications, returns | Sales, Accounting, Inventory |
| 7 | Chief-of-Staff | (all agents) | none — delegates only | everyone |
| 8 | Inventory & Procurement | inventory, purchasing | PO drafts | Sales, Ecommerce, Accounting |
| 9 | Customer Support | support-desk | ticket replies | Ecommerce, CRM, HR |
| 10 | Finance-Ops / Compliance | accounting-ledger, documents | reminder emails | Accounting, HR |
