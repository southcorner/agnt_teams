/**
 * Write-action approval gate (docs/07-security-and-guardrails.md).
 *
 * Any tool listed in WRITE_TOOLS is intercepted via the SDK's canUseTool
 * callback: the call is serialized into an approval card, surfaced to the
 * human (chat UI or CLI), and only executes on an explicit "approve".
 * Rejections are fed back to the agent with the reason. Every decision is
 * audit-logged. Requests time out to DENY after APPROVAL_TIMEOUT_MS.
 */
import { randomUUID } from 'node:crypto';
import type { CanUseTool, PermissionResult } from '@anthropic-ai/claude-agent-sdk';
import { storefrontWriteToolNames } from './connectors/storefront-mock/server.js';
import { auditWrite } from './audit.js';

export const WRITE_TOOLS = new Set<string>(storefrontWriteToolNames);

const APPROVAL_TIMEOUT_MS = 4 * 60 * 1000;

export interface ApprovalCard {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  requestedAt: string;
}

interface Pending {
  card: ApprovalCard;
  resolve: (r: PermissionResult) => void;
  timer: NodeJS.Timeout;
}

const pending = new Map<string, Pending>();

export function listPendingApprovals(): ApprovalCard[] {
  return [...pending.values()].map((p) => p.card);
}

/** Resolve an approval from the UI/CLI. Returns false if the id is unknown (already resolved/timed out). */
export function resolveApproval(id: string, decision: 'approve' | 'reject', reason?: string): boolean {
  const p = pending.get(id);
  if (!p) return false;
  clearTimeout(p.timer);
  pending.delete(id);
  auditWrite({ event: 'ApprovalDecision', approval_id: id, tool: p.card.tool, input: p.card.input, decision, reason: reason ?? null });
  if (decision === 'approve') {
    p.resolve({ behavior: 'allow', updatedInput: p.card.input });
  } else {
    p.resolve({
      behavior: 'deny',
      message: `The CEO rejected this action${reason ? `: ${reason}` : ''}. Do not retry it; explain what was requested and that it was declined.`,
    });
  }
  return true;
}

/**
 * Build the canUseTool callback. `onAsk` is how the approval card reaches the
 * human (SSE event in the web chat, prompt in the CLI).
 */
export function makeApprovalGate(onAsk: (card: ApprovalCard) => void): CanUseTool {
  return async (toolName, input) => {
    if (!WRITE_TOOLS.has(toolName)) {
      // Read tools are pre-allowed via allowedTools; anything else landing
      // here is unexpected — deny by default (docs/07: read-first posture).
      auditWrite({ event: 'PermissionDenied', tool: toolName, input, reason: 'not allowlisted' });
      return { behavior: 'deny', message: `Tool ${toolName} is not permitted in this phase.` };
    }
    const card: ApprovalCard = {
      id: randomUUID(),
      tool: toolName,
      input: input as Record<string, unknown>,
      requestedAt: new Date().toISOString(),
    };
    auditWrite({ event: 'ApprovalRequested', approval_id: card.id, tool: card.tool, input: card.input });
    return await new Promise<PermissionResult>((resolve) => {
      const timer = setTimeout(() => {
        pending.delete(card.id);
        auditWrite({ event: 'ApprovalTimeout', approval_id: card.id, tool: card.tool });
        resolve({ behavior: 'deny', message: 'Approval request timed out with no human decision. The action was NOT executed.' });
      }, APPROVAL_TIMEOUT_MS);
      pending.set(card.id, { card, resolve, timer });
      onAsk(card);
    });
  };
}
