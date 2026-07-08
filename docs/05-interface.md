# 05 — Interface

Two surfaces in v1: a **web dashboard** and a **chat interface**, sharing one session/auth layer. Digest channels (email/WhatsApp) are a later phase.

## Web dashboard

### Executive Home (default landing for CEO role)

- **Executive scorecard** — the Chief-of-Staff's KPI row: revenue (today/MTD vs. target), cash & runway, gross margin trend, order-queue health, blended ROAS/CAC, headcount, open-alert count. Each tile links into the owning agent's page.
- **Daily briefing card** — the morning briefing rendered as scannable sections (what happened, what's off-track, what needs you), each item with source citations and a "discuss" button that opens chat pre-loaded with that context.
- **Alert feed** — the Chief-of-Staff's triaged stream: severity-ranked, deduped, bundled (Scenario D in [03 — Collaboration](03-collaboration.md) arrives as one card, not four). Filter by agent, severity, status. Every alert: acknowledge / snooze / open in chat.
- **Approval queue** — see below; badge count always visible in the header.

### Agent pages (one per specialist)

A consistent layout per agent, driven by the KPIs defined in [02 — Agent Roster](02-agent-roster.md):

- **KPI header row** for that domain (e.g., Sales: revenue, AOV, sell-through, margin, target attainment).
- **Charts section** — trends and breakdowns; every chart states its data source and `synced_at` freshness.
- **Agent's current findings** — the latest scheduled-scan outputs (anomalies, reports) in reverse chronological order.
- **Scoped chat panel** — talk directly to this agent about its domain.
- **Activity tab** — everything this agent did (queries served, events emitted, actions taken), from the audit log.

### Approval queue (the human-in-the-loop surface)

Every write action any agent wants to take lands here before execution:

- Card shows: agent, action class, exact payload preview (the actual email text, the actual PO lines, the actual tracking update), the agent's reasoning, and data citations.
- Actions: **approve / edit-then-approve / reject (with reason — fed back to the agent) / always-allow this action class** (creates a standing rule, recorded in the policy log; see [07 — Security](07-security-and-guardrails.md)).
- Batch approval for homogeneous items (e.g., 34 tracking-update pushes) with expandable per-item preview.
- SLA nudge: items pending beyond a configurable age escalate into the alert feed.

### Admin area

Connector status (last sync, error states, rate-limit headroom), agent config viewer, policy log, user/role management, event-bus dead-letter list.

## Chat interface

- **Default recipient: Chief-of-Staff.** The user just asks; routing to specialists is invisible unless the user @-mentions a specific agent (`@sales`, `@accounting`) to scope the conversation.
- **Answers are composed, not just text:** numbers with inline source citations (system + record + sync time), charts rendered inline, and links to the relevant dashboard page. Long analyses arrive as a summary + expandable detail.
- **Cross-domain answers show their work:** which agents contributed, with each contribution attributed (the Scenario A answer pattern).
- **Actions from chat:** when an answer implies an action ("Inventory has a PO draft ready"), the chat shows the approval card inline — approving from chat and from the queue are the same operation.
- **Context continuity:** conversations are sessions; "and how does that compare to last quarter?" works. Briefing items and alert cards deep-link into a chat pre-seeded with their full context.
- **Scheduled outputs land in chat too:** the daily briefing appears as a Chief-of-Staff message each morning, so the chat thread doubles as the company's running logbook.

## Role-based views

| Role | Sees |
|---|---|
| CEO / Head | Everything: executive home, all agent pages, all approvals |
| Department head | Their agent's page + scoped chat; approvals for their domain's actions; executive scorecard tiles they're entitled to |
| Ops staff (optional) | Task-level views (e.g., Ecommerce order queue) without financial KPIs |

Entitlements are enforced server-side per [07 — Security](07-security-and-guardrails.md) — the chat refuses cross-domain questions from users not entitled to that domain's data.

## Design requirements

- **Responsive:** the CEO checks the briefing on a phone; executive home and chat must be first-class on mobile. Approval queue must be fully operable from mobile.
- **Freshness honesty:** every number is visibly either "live" or "as of <synced_at>". No undated figures anywhere.
- **Speed:** dashboard KPIs read from the snapshot store (sub-second); only drill-downs and "right now" questions pay live-API latency, with visible loading states.
- **Notification discipline:** push/badge only for high-severity alerts and approval requests; everything else waits in the feed. The product must never train the CEO to ignore it.

## Later-phase interface features

- Email/WhatsApp daily-digest delivery with reply-to-chat.
- Slack/Teams app mirroring alerts and approvals.
- Voice briefing ("read me the morning brief").
- Board-pack / investor-report one-click generation from Chief-of-Staff.
