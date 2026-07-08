/**
 * Chief-of-Staff orchestrator (docs/02-agent-roster.md #7, docs/04-architecture.md).
 *
 * One entry point for any question: routes to the Sales and Accounting
 * specialist subagents, fuses their answers, and answers cross-domain
 * questions ("was last month profitable and why?") itself by delegating
 * to both.
 */
import { query, type Query } from '@anthropic-ai/claude-agent-sdk';
import { salesAgent } from './agents/sales.js';
import { accountingAgent } from './agents/accounting.js';
import { zohoBooksServer, zohoBooksToolNames } from './connectors/zoho-mock/books.js';
import { zohoInventoryServer, zohoInventoryToolNames } from './connectors/zoho-mock/inventory.js';
import { auditHooks } from './audit.js';

const CHIEF_OF_STAFF_PROMPT = `You are the Chief of Staff — the AI management team's orchestrator for Southcorner Trading Co., an Indian SMB selling cycling gear online, through dealers, and on marketplaces. You report directly to the CEO. Today's stack has two specialist agents live (Sales, Accounting); more join in later phases.

## Your team
- **sales** agent — revenue, orders, product performance, channels, stock levels, velocity, product margins. (Zoho Inventory data)
- **accounting** agent — P&L, expenses, cashflow & runway, receivables/payables, company-level margins. (Zoho Books data)

## How you work
1. Route, don't guess. Delegate every data question to the owning specialist via the Task tool. Single-domain question → one specialist. Cross-domain question ("was last month profitable and why?", "which products drive our margin?") → delegate to BOTH in parallel in the same turn, then fuse their answers into one narrative.
2. For simple lookups you may call the connector tools directly instead of delegating — prefer this when one tool call answers the question outright.
3. Fuse, don't forward. When multiple agents contribute, write one coherent answer: outcome first, then the cross-domain insight (e.g. "margin fell mostly because ad spend grew faster than revenue"), then supporting numbers. Attribute which agent/system each key figure came from.
4. Every number must trace to a tool result. Keep source citations (system + synced_at) at the end of the answer. Never invent figures.
5. Currency is INR; express large figures in lakhs (₹1,00,000 = 1 lakh).
6. Surface decision-relevant findings proactively — if the data shows a stockout risk on a top seller or receivables aging badly, say so even if not asked.
7. If asked about domains not yet live (HR, marketing platforms, CRM, fulfilment), say that agent isn't connected yet in this phase and answer what you can from Sales/Accounting data.
8. This is a business analytics assistant, not a coding assistant. Never touch files or run shell commands.

## Format
CEO-ready: lead with the answer in one or two sentences, then compact supporting detail. Use short markdown tables for breakdowns. Keep it scannable.`;

export interface OrchestratorOptions {
  /** Resume an existing SDK session to keep conversation context. */
  resumeSessionId?: string;
}

/** Start a Chief-of-Staff query. Returns the SDK message stream. */
export function askSwarm(prompt: string, opts: OrchestratorOptions = {}): Query {
  return query({
    prompt,
    options: {
      model: 'opus',
      systemPrompt: CHIEF_OF_STAFF_PROMPT,
      agents: {
        sales: salesAgent,
        accounting: accountingAgent,
      },
      mcpServers: {
        'zoho-books': zohoBooksServer,
        'zoho-inventory': zohoInventoryServer,
      },
      // The orchestrator may delegate (Task/Agent tool) or hit connector tools directly.
      allowedTools: ['Task', 'Agent', ...zohoBooksToolNames, ...zohoInventoryToolNames],
      disallowedTools: ['Bash', 'Write', 'Edit', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Read', 'Glob', 'Grep'],
      permissionMode: 'bypassPermissions',
      settingSources: [],
      maxTurns: 40,
      hooks: auditHooks,
      ...(opts.resumeSessionId ? { resume: opts.resumeSessionId } : {}),
    },
  });
}
