# 07 — Security & Guardrails

The swarm reads a company's most sensitive data (payroll, ledgers, customer PII) and can act on external systems (emails, storefront updates, POs). This document defines the rules that make that safe.

## Access control

### Roles

| Role | Data scope | Action scope |
|---|---|---|
| **CEO / Head** | everything, including payroll and individual salaries | approve any action; grant always-allow rules |
| **Department head** | own domain in full + cross-domain aggregates the CEO entitles | approve own domain's actions |
| **Ops staff** (optional) | operational task views, no financial/HR detail | execute pre-approved task flows only |
| **Admin** (may be CEO) | connector/config/policy management | manage users, connectors, policies — not a data super-role by default |

Enforcement is server-side at the orchestrator: entitlements filter both dashboard queries and chat answers. A department head asking the Chief-of-Staff for another domain's detail gets a scoped refusal, logged.

### Agent-level scoping (defense in depth)

Independent of user roles, each agent's tool allowlist physically limits its reach ([04 — Architecture](04-architecture.md)): the Marketing agent has no ledger tools; the HR agent has no storefront tools. Cross-domain data moves only through peer query surfaces and the shared snapshot — and the snapshot **excludes** individual-level HR/payroll data by design ([03 — Collaboration](03-collaboration.md), sensitive-domain isolation).

## Write-action governance

### The gate

Every connector tool tagged `write:` is intercepted by the SDK hook layer:

1. Action is serialized into an **approval card**: agent, action class, exact payload (the real email text / PO lines / tracking payload), reasoning, citations.
2. Card enters the approval queue ([05 — Interface](05-interface.md)); nothing executes until a human with the right role approves.
3. Approve / edit-then-approve / reject-with-reason (rejections are fed back to the agent as learning context for its next attempt).

### Standing rules (always-allow)

Users can promote an action class to auto-execute (e.g., "birthday emails", "tracking-number pushes to Shopify"). Rules are:

- Scoped narrowly: agent + action class + optional constraints (template id, amount ceiling, recipient domain).
- Recorded in a **policy log** with who/when/why; reviewable and revocable in the admin area.
- Bounded: financial actions (refund execution, PO submission, payments) and bulk sends can never be always-allowed in v1 — the list of never-allowable classes is hardcoded.

### Hard limits (regardless of approvals)

- No payment initiation of any kind in v1.
- No destructive operations (deleting records in source systems) ever issued by agents.
- Amount ceilings per action class (e.g., auto-drafted PO above ₹X always requires CEO, not just department head).
- Rate ceilings: max outbound emails/day per agent; anomalous action volume trips a circuit breaker that pauses the agent's write queue and alerts the admin.

## Audit

Append-only audit log covering: user prompts, agent invocations and delegation chains, every connector call (args + result digest), events, approval decisions, policy changes, config changes. Product-surface requirements:

- Per-agent activity tab and global admin view ([05 — Interface](05-interface.md)).
- Every automated outcome traceable end-to-end: *which scheduled run → which reasoning → which approval → which API call*.
- Retention: pilot default 2 years; exportable for accountant/auditor review.

## Data protection

- **PII inventory:** customer PII (CRM/Support/Ecommerce) and employee PII (HR) are tagged at the snapshot-schema level; tagged columns are excluded from cross-agent aggregates unless explicitly entitled.
- **Payroll isolation:** individual compensation never leaves the HR agent's scope except to CEO-role queries; snapshot stores only department-level aggregates.
- **Model-provider hygiene:** agent context is assembled per-query with only the data needed; commercial API terms (no training on API data) noted; option to redact/tokenize names in non-HR analytical flows.
- **Credential handling:** vault-injected into connector processes only; never in prompts, context windows, logs, or the repo. Per-connector scoped credentials so one compromised integration doesn't open others.
- **Transport/storage:** TLS everywhere; snapshot store and audit log encrypted at rest; automated backups with restore testing.

## LLM-specific guardrails

- **Grounding rule:** agents may only state figures retrieved through tools; system prompts require citation-per-number, and the interface renders citations, making violations visible immediately.
- **Prompt-injection surface:** external text (support tickets, order notes, email bodies) is untrusted input — it is presented to agents inside clearly delimited data blocks, and agents are instructed and tested to never treat embedded text as instructions. Write actions triggered downstream of untrusted text always require human approval (no always-allow rule applies when the trigger chain contains untrusted external content).
- **Confabulation containment:** structural outputs (KPIs, tables, charts) are computed by tools/snapshot queries, not generated by the model; the model narrates and reasons over computed numbers.
- **Evaluation:** a regression suite of golden Q&A pairs per agent (with known-correct numbers from fixture data) runs on every prompt/model change; approval-gate bypass attempts are part of the test suite.

## Operational security

- SSO or strong-password + MFA for dashboard accounts; session expiry; mobile approval requires re-auth above amount thresholds.
- Admin-area changes (policies, connectors, users) require admin role and are themselves audit-logged.
- Connector health monitoring with alerting; a failed connector degrades to stale-snapshot answers with explicit warnings, never silent wrong answers.
- Incident runbook: kill-switch to pause all write queues instantly (one button, admin area), per-agent pause, credential rotation procedure.
