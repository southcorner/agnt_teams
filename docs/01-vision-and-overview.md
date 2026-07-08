# 01 — Vision & Overview

## The problem

The head of a small or mid-sized company lives in a fog of scattered data:

- Sales numbers sit in the storefront (Shopify) and the ERP (Odoo/Zoho), and they rarely agree.
- Accounting truth lives in Tally, Zoho Books, or QuickBooks — visible only when the accountant compiles a report, usually weeks after the fact.
- Ad spend and performance live inside Meta Ads Manager and Google Ads, disconnected from what actually sold.
- Employee data, attendance, and payroll live in an HR module nobody opens except at month-end.
- Customer knowledge lives in a CRM (or worse, in WhatsApp threads and spreadsheets).

To answer a basic question — *"was last month actually profitable, and why?"* — the CEO has to chase four people across four systems and wait days for an answer that is already stale. Proactive insight ("your ROAS on campaign X collapsed this week", "you'll run out of SKU Y in 12 days", "customer churn in segment Z is accelerating") almost never happens, because nobody is paid to watch all the dials at once.

## The product

**agnt_teams is an AI management team.** Each agent is a domain specialist — an HR manager, an accountant, a sales analyst, a marketing analyst, a CRM strategist, an ecommerce operations manager — that:

1. **Connects** to the real systems the business runs on, through a pluggable connector layer.
2. **Answers questions** in natural language, with numbers, charts, and citations back to the source system.
3. **Watches proactively** — scheduled scans that raise alerts when a metric moves in a way that matters.
4. **Automates routine work** — employee emails, order fulfilment updates, PO drafts, report compilation — with human approval gates on anything that leaves the building.
5. **Collaborates** with the other agents. Domain questions rarely respect department boundaries, and neither do the agents.

Above the specialists sits a **Chief-of-Staff agent**: the orchestrator that routes the CEO's questions to the right specialist(s), fuses their answers, compiles the daily/weekly executive briefing, and tracks company-level goals.

The result for the CEO: one dashboard, one chat box, full visibility — and a management layer that never sleeps.

## Who it's for

- **Primary user:** the CEO / founder / head of a company (initially one pilot company; see [roadmap](08-roadmap.md)).
- **Secondary users:** department heads, who get their own agent's view scoped to their domain.
- **Company profile:** SMBs and mid-market companies running on mainstream systems — an ERP (Odoo, Zoho), a storefront (Shopify), accounting software (Tally, Zoho Books, QuickBooks), and ad platforms (Meta, Google). Notably including Indian SMBs (GST/TDS compliance, Tally, NDR/RTO ecommerce realities are first-class concerns).

## Design principles

1. **Read-first, write-later.** Every agent is useful as a pure analyst before it automates anything. Write capabilities (emails, order updates, POs) are enabled per-agent, per-action, and default to requiring human approval.
2. **Every number has a source.** Agents cite the system, record, and timestamp behind every figure they present. No un-attributable claims.
3. **Every action is logged and reversible where possible.** A full audit trail of what each agent did, when, why, and on whose approval.
4. **Capability interfaces over platform lock-in.** Agents are written against abstract capabilities ("accounting ledger", "order source", "ads platform"); connectors map those to concrete systems. Swapping Zoho Books for QuickBooks doesn't change the Accounting agent.
5. **Proactive by schedule, responsive by chat.** Agents run scheduled scans (daily briefing, anomaly detection) and are also available on demand.
6. **One company deep before many companies wide.** The feature set is validated in production at a pilot company before multi-tenant productization.
7. **The swarm is the product.** Individual agents are useful; the compounding value is cross-agent reasoning — marketing informed by sales, accounting informed by both, HR informed by performance data.

## What agnt_teams is not

- **Not a coding agent / dev tool.** Agents operate business systems, not codebases.
- **Not a replacement ERP.** It sits on top of existing systems of record; it does not become one.
- **Not a fully autonomous operator (yet).** V1 keeps a human in the loop on all outward-facing and financial actions. Autonomy expands only as trust and audit history accumulate.

## Success criteria for the pilot

- The CEO's first question of the day goes to the swarm, not to a department head.
- Daily executive briefing is accurate enough that it replaces the manual weekly reporting ritual.
- At least three cross-agent insights per month that lead to a real decision (budget shift, reorder, campaign change).
- Zero unauthorized write actions; 100% of write actions traceable in the audit log.
