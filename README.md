# agnt_teams

**An AI management team for your company.**

agnt_teams is a swarm of task-specific AI agents — not coding agents — that act as domain specialists across a company's operations: HR, accounting, sales, marketing, CRM, ecommerce, inventory, support, and compliance. Each agent connects to the systems the business already runs on (ERP, storefronts, ad platforms, accounting software), answers questions in plain language, surfaces KPIs proactively, and automates routine work — all reporting up to the CEO or head of the company through a single dashboard and chat interface.

Agents don't work in silos. The Marketing agent reads Sales data to suggest campaigns. The Accounting agent cross-references expenses against revenue to explain P&L movements. The Ecommerce agent fulfils an order and tells Sales and Accounting about it. A Chief-of-Staff agent orchestrates all of them and compiles the executive briefing.

## Status

**Stage 2 — Pilot MVP (in progress).** The Chief-of-Staff orchestrator with **Sales** and **Accounting** agents is live over a **mock Zoho connector** (deterministic fixture data for a fictional pilot, Southcorner Trading Co.), with a web chat interface and an append-only audit log. Swap the mock connector for the real Zoho one and the agents work unchanged. See the [roadmap](docs/08-roadmap.md).

### Run it

Requires Node 20+, and either [Claude Code](https://claude.com/claude-code) logged in or `ANTHROPIC_API_KEY` set (the swarm runs on the Claude Agent SDK).

```bash
npm install
npm run dev          # web chat at http://localhost:3141
npm run ask -- "Was last month profitable? Why?"   # one-off CLI question
```

Try: *"How did we do this month vs last month?"*, *"Which products are at stockout risk?"*, *"Who owes us money?"*, *"What's our cash runway?"* — cross-domain questions get delegated to both agents in parallel and fused into one answer, with every number cited to its source system.

### Code layout

| Path | What it is |
|---|---|
| `src/orchestrator.ts` | Chief-of-Staff: routing, delegation, answer fusion |
| `src/agents/` | Sales + Accounting agent definitions (prompt + scoped tools) |
| `src/connectors/zoho-mock/` | Mock Zoho Books + Inventory MCP servers over fixture data — the `accounting-ledger` and `order-source` capability contracts |
| `src/audit.ts` | Append-only JSONL audit log via SDK hooks (`audit/`) |
| `src/server.ts` + `web/` | Express + SSE chat server and single-page chat UI |
| `src/cli.ts` | Terminal one-shot: `npm run ask -- "…"` |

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
