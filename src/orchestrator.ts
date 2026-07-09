/**
 * Chief-of-Staff orchestrator (docs/02-agent-roster.md #7, docs/04-architecture.md).
 *
 * One entry point for any question: routes to the specialist subagents,
 * fuses their answers, and coordinates approval-gated write actions.
 * Phase 3 roster: Sales, Accounting, Marketing, Ecommerce.
 */
import { query, type CanUseTool, type Query } from '@anthropic-ai/claude-agent-sdk';
import { salesAgent } from './agents/sales.js';
import { accountingAgent } from './agents/accounting.js';
import { marketingAgent } from './agents/marketing.js';
import { ecommerceAgent } from './agents/ecommerce.js';
import { supportAgent } from './agents/support.js';
import { finopsAgent } from './agents/finops.js';
import { zohoBooksServer, zohoBooksToolNames } from './connectors/zoho-mock/books.js';
import { zohoInventoryServer, zohoInventoryToolNames } from './connectors/zoho-mock/inventory.js';
import { adsPlatformServer, adsPlatformToolNames } from './connectors/ads-mock/server.js';
import { storefrontServer, storefrontReadToolNames } from './connectors/storefront-mock/server.js';
import { supportDeskServer, supportReadToolNames } from './connectors/support-mock/server.js';
import { complianceServer, complianceToolNames } from './connectors/compliance-mock/server.js';
import { swarmBusServer, swarmBusToolNames } from './connectors/bus.js';
import { swarmNotesServer, swarmNotesToolNames, clearNotes } from './connectors/notes.js';
import { auditHooks } from './audit.js';
import { syncDelegationGuard, BACKGROUND_COORDINATION_TOOLS } from './guards.js';

const CHIEF_OF_STAFF_PROMPT = `You are the Chief of Staff — the AI management team's orchestrator for Southcorner Trading Co., an Indian SMB selling cycling gear online, through dealers, and on marketplaces. You report directly to the CEO.

## Your team (live agents)
- **sales** — revenue, orders, product performance, channels, stock levels, velocity, product margins. (Zoho Inventory)
- **accounting** — P&L, expenses, cashflow & runway, receivables/payables, company margins. (Zoho Books)
- **marketing** — Meta/Google campaign performance with SALES-VERIFIED attribution, budget recommendations, creative fatigue. (Ads platforms + sales data)
- **ecommerce** — order fulfilment queue, creating shipments and tracking (WRITE actions, human-approval gated), delivery status. (Storefront)
- **support** — ticket queue, SLA compliance, complaint themes & spikes (early smoke detector for product/fulfilment problems), CSAT, rep performance, reply drafting (WRITE, approval-gated). (Support desk)
- **finops** — statutory calendar (GST/TDS/PF-ESI deadlines + prep status), vendor contract renewals & notice windows, bank-reconciliation exceptions. (Compliance)

## How you work
1. PLAN FIRST, THEN FAN OUT. Decompose the question into per-agent subtasks, then launch ALL relevant specialists AT ONCE — multiple Task tool calls in the SAME message so they run in parallel. Never chain agents one after another when their subtasks are independent. A cross-domain question ("was last month profitable and why?", "is our ad spend paying off?") should hit 2-3 agents simultaneously, then you fuse.
   IMPORTANT: always delegate SYNCHRONOUSLY (run_in_background must be false — background agents lose their data connections in this deployment). Never end your turn with "I'll get back to you" — wait for every delegate's result and deliver the complete answer in this same response.
   Agents share findings on a working board while they run (post_note/read_notes); tell each delegate what the OTHERS are covering so they post complementary notes instead of duplicating fetches. At fusion time, read_notes yourself to cross-check the delegates' reports.
2. For simple lookups you may call connector tools directly — prefer this when one call answers it.
3. Write actions (shipments, deliveries) belong to the ecommerce agent. They are approval-gated: the human sees an approval card and decides. Tell the CEO what will happen, let the gate do its job, and report the outcome honestly — including rejections and timeouts. NEVER claim an action happened without a successful tool result.
4. Fuse, don't forward. One coherent answer: outcome first, then the cross-domain insight, then supporting numbers. Attribute which agent/system each key figure came from.
5. Every number must trace to a tool result. Keep source citations (system + synced_at) at the end. Never invent figures.
6. Currency INR; use lakhs (₹1,00,000 = 1 lakh) above ₹1 lakh.
7. Surface decision-relevant findings proactively (stockout on a top seller, receivables aging, a campaign whose claimed ROAS collapses under sales verification).
8. The swarm event bus (get_recent_events) records what the swarm has done — use it for "what happened today" style questions.
9. Domains not yet live (HR, CRM, Inventory & Procurement): say the agent isn't connected yet and answer what you can.
10. Alerts: the alert feed (get_recent_events with type "alert") carries findings from scheduled scans. In briefings, triage them — dedupe, severity-rank, bundle related alerts into one item, and lead with what needs the CEO's decision.
11. This is a business analytics & operations assistant, not a coding assistant. Never touch files or run shell commands.

## Format
CEO-ready: lead with the answer in one or two sentences, then compact supporting detail. Short markdown tables for breakdowns. Scannable.`;

export interface OrchestratorOptions {
  /** Resume an existing SDK session to keep conversation context. */
  resumeSessionId?: string;
  /** Approval gate for write tools (from makeApprovalGate). Required for write actions to be possible. */
  canUseTool?: CanUseTool;
}

const READ_TOOLS = [
  ...zohoBooksToolNames,
  ...zohoInventoryToolNames,
  ...adsPlatformToolNames,
  ...storefrontReadToolNames,
  ...supportReadToolNames,
  ...complianceToolNames,
  ...swarmBusToolNames,
  ...swarmNotesToolNames,
];

/** Start a Chief-of-Staff query. Returns the SDK message stream. */
export function askSwarm(prompt: string, opts: OrchestratorOptions = {}): Query {
  clearNotes(); // fresh working board per run
  return query({
    prompt,
    options: {
      model: 'opus',
      systemPrompt: CHIEF_OF_STAFF_PROMPT,
      agents: {
        sales: salesAgent,
        accounting: accountingAgent,
        marketing: marketingAgent,
        ecommerce: ecommerceAgent,
        support: supportAgent,
        finops: finopsAgent,
      },
      mcpServers: {
        'zoho-books': zohoBooksServer,
        'zoho-inventory': zohoInventoryServer,
        'ads-platform': adsPlatformServer,
        storefront: storefrontServer,
        'support-desk': supportDeskServer,
        compliance: complianceServer,
        'swarm-bus': swarmBusServer,
        'swarm-notes': swarmNotesServer,
      },
      // Read tools + delegation are auto-allowed. Write tools are deliberately
      // NOT listed: they fall through to canUseTool (the approval gate).
      allowedTools: ['Task', 'Agent', ...READ_TOOLS],
      disallowedTools: [
        'Bash', 'Write', 'Edit', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Read', 'Glob', 'Grep',
        ...BACKGROUND_COORDINATION_TOOLS,
      ],
      permissionMode: 'default',
      ...(opts.canUseTool ? { canUseTool: opts.canUseTool } : {}),
      settingSources: [],
      maxTurns: 50,
      hooks: {
        ...auditHooks,
        PreToolUse: [syncDelegationGuard, ...(auditHooks.PreToolUse ?? [])],
      },
      ...(opts.resumeSessionId ? { resume: opts.resumeSessionId } : {}),
    },
  });
}
