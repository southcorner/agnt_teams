# agnt_teams

**An AI management team for your company.**

agnt_teams is a swarm of task-specific AI agents — not coding agents — that act as domain specialists across a company's operations: HR, accounting, sales, marketing, CRM, ecommerce, inventory, support, and compliance. Each agent connects to the systems the business already runs on (ERP, storefronts, ad platforms, accounting software), answers questions in plain language, surfaces KPIs proactively, and automates routine work — all reporting up to the CEO or head of the company through a single dashboard and chat interface.

Agents don't work in silos. The Marketing agent reads Sales data to suggest campaigns. The Accounting agent cross-references expenses against revenue to explain P&L movements. The Ecommerce agent fulfils an order and tells Sales and Accounting about it. A Chief-of-Staff agent orchestrates all of them and compiles the executive briefing.

## Status

**Stage 1 — Feature definition.** This repository currently contains the full feature documentation. No application code yet. See the [roadmap](docs/08-roadmap.md) for what comes next.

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
