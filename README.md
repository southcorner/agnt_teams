# Cabinet.ai

**An AI management team for your company.** *(product name: **Cabinet** — repo keeps its working slug `agnt_teams`)*

Cabinet is a swarm of task-specific AI agents — not coding agents — that act as domain specialists across a company's operations: HR, accounting, sales, marketing, CRM, ecommerce, inventory, support, and compliance. Each agent connects to the systems the business already runs on (ERP, storefronts, ad platforms, accounting software), answers questions in plain language, surfaces KPIs proactively, and automates routine work — all reporting up to the CEO or head of the company through a single dashboard and chat interface.

Agents don't work in silos. The Marketing agent reads Sales data to suggest campaigns. The Accounting agent cross-references expenses against revenue to explain P&L movements. The Ecommerce agent fulfils an order and tells Sales and Accounting about it. A Chief-of-Staff agent orchestrates all of them and compiles the executive briefing.

## Status

**Stage 5 — Proactive layer (in progress).** Seven agents are live behind the Chief-of-Staff orchestrator — **Sales, Accounting, Marketing** (sales-verified ad attribution), **Ecommerce** (write-capable: shipments/tracking), **Customer Support** (themes, SLA, gated replies), and **Fin-Ops/Compliance** (statutory calendar, contracts, reconciliation) — all over **mock connectors** (deterministic fixture data for a fictional pilot, Southcorner Trading Co.).

The swarm now works proactively: a **scheduler** compiles the daily executive briefing at 06:30 and runs recurring anomaly scans (stock, spend/compliance, fulfilment-and-ticket SLA) that publish **alerts** — triaged and bundled by the Chief of Staff, shown as chips in the chat UI. Write actions stop at the **human approval gate** (approve / reject / always-allow with a policy log); scheduled runs are hard read-only. Parallel fan-outs share findings on an open **working board**. A golden-answer **eval suite** (`npm run eval`) checks the swarm against fixture-computed ground truth. Swap the mocks for real connectors and the agents work unchanged. See the [roadmap](docs/08-roadmap.md).

### Run it

Requires Node 20+, and either [Claude Code](https://claude.com/claude-code) logged in or `ANTHROPIC_API_KEY` set (the swarm runs on the Claude Agent SDK).

```bash
npm install
npm run dev          # web chat at http://localhost:3141
npm run ask -- "Was last month profitable? Why?"   # one-off CLI question
```

Try: *"Was last month profitable? Why?"*, *"Is our ad spend actually paying off? Verify against real sales."*, *"What's in the fulfilment queue? Ship anything breaching SLA."* (you'll get approval cards to sign off each shipment), *"What has the swarm done today?"* — cross-domain questions get delegated to the relevant agents in parallel and fused into one answer, with every number cited to its source system.

### Code layout

| Path | What it is |
|---|---|
| `src/orchestrator.ts` | Chief-of-Staff: routing, parallel delegation, answer fusion |
| `src/agents/` | Sales, Accounting, Marketing, Ecommerce agent definitions (prompt + scoped tools) |
| `src/approvals.ts` | Write-action approval gate (SDK `canUseTool` → human decision, timeout = deny) |
| `src/events.ts` + `src/connectors/bus.ts` | Event bus (JSONL) + `get_recent_events` tool |
| `src/connectors/zoho-mock/` | Mock Zoho Books + Inventory — `accounting-ledger` / `order-source` capabilities |
| `src/connectors/ads-mock/` | Mock Meta + Google Ads — `ads-platform` capability (claimed vs verified revenue) |
| `src/connectors/storefront-mock/` | Mock storefront fulfilment — read queue + gated write tools (`create_shipment`, `mark_delivered`) |
| `src/audit.ts` | Append-only JSONL audit log via SDK hooks (`audit/`) |
| `src/server.ts` + `web/` | Express + SSE chat server, approval endpoints, single-page chat UI |
| `src/cli.ts` | Terminal one-shot with y/N approval prompts: `npm run ask -- "…"` |
| `scripts/` | Offline gate tests (`test-gate.ts`) and a chat driver for e2e testing |

## Documentation

| Doc | What it covers |
|---|---|
| [01 — Vision & Overview](docs/01-vision-and-overview.md) | The problem, the product, design principles |
| [02 — Agent Roster](docs/02-agent-roster.md) | Every agent in depth: features, automations, KPIs, alerts |
| [03 — Collaboration Model](docs/03-collaboration.md) | How agents work together: matrix, events, scenarios |
| [04 — Architecture](docs/04-architecture.md) | Claude Agent SDK, MCP connector layer, data & scheduling |
| [05 — Interface](docs/05-interface.md) | Web dashboard + chat UX |
| [06 — Integrations](docs/06-integrations.md) | Connector specs: Odoo, Zoho, Shopify, Meta/Google Ads, Tally, QuickBooks |
| [07 — Security & Guardrails](docs/07-security-and-guardrails.md) | Access control, write approvals, audit, PII |
| [08 — Roadmap](docs/08-roadmap.md) | Phased build plan from pilot to product |

## Approach

- **Built for one company first, productized later.** Features are validated against a real business before being generalized.
- **Foundation:** [Claude Agent SDK](https://docs.claude.com/en/api/agent-sdk/overview) — each business agent is a subagent with scoped tools; platform connectors are MCP servers.
- **Read-first, then write.** Agents start as analysts (read-only). Write actions (sending emails, updating orders, drafting POs) are opt-in and gated by human approval.
- **Capability interfaces, not hard-wired platforms.** The Accounting agent depends on an "accounting ledger" capability — whether that's Zoho Books, Tally, or QuickBooks underneath is a connector detail.
