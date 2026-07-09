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
import fs from 'node:fs';
import path from 'node:path';
import type { CanUseTool, PermissionResult } from '@anthropic-ai/claude-agent-sdk';
import { storefrontWriteToolNames } from './connectors/storefront-mock/server.js';
import { supportWriteToolNames } from './connectors/support-mock/server.js';
import { auditWrite } from './audit.js';

export const WRITE_TOOLS = new Set<string>([...storefrontWriteToolNames, ...supportWriteToolNames]);

/**
 * Action classes that can NEVER be promoted to always-allow
 * (docs/07-security-and-guardrails.md hard limits): outbound customer
 * communication stays human-approved per message in this phase.
 */
export const NEVER_ALWAYS_ALLOW = new Set<string>(supportWriteToolNames);

const APPROVAL_TIMEOUT_MS = 4 * 60 * 1000;

// ---------- standing always-allow rules (policy log) ----------
export interface PolicyRule {
  tool: string;
  addedAt: string;
}

const POLICY_FILE = path.resolve(process.cwd(), 'data', 'policy.json');

function loadPolicy(): PolicyRule[] {
  try {
    return (JSON.parse(fs.readFileSync(POLICY_FILE, 'utf8')) as { rules: PolicyRule[] }).rules;
  } catch {
    return [];
  }
}
let policyRules: PolicyRule[] = loadPolicy();

function savePolicy(): void {
  fs.mkdirSync(path.dirname(POLICY_FILE), { recursive: true });
  fs.writeFileSync(POLICY_FILE, JSON.stringify({ rules: policyRules }, null, 2));
}

export function listPolicyRules(): PolicyRule[] {
  return [...policyRules];
}

export function addPolicyRule(tool: string): boolean {
  if (NEVER_ALWAYS_ALLOW.has(tool) || !WRITE_TOOLS.has(tool)) return false;
  if (policyRules.some((r) => r.tool === tool)) return true;
  policyRules.push({ tool, addedAt: new Date().toISOString() });
  savePolicy();
  auditWrite({ event: 'PolicyRuleAdded', tool });
  return true;
}

export function removePolicyRule(tool: string): boolean {
  const before = policyRules.length;
  policyRules = policyRules.filter((r) => r.tool !== tool);
  if (policyRules.length !== before) {
    savePolicy();
    auditWrite({ event: 'PolicyRuleRemoved', tool });
    return true;
  }
  return false;
}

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

/**
 * Resolve an approval from the UI/CLI. 'always' approves AND adds a standing
 * always-allow rule for that action class (if the class permits it).
 * Returns false if the id is unknown (already resolved/timed out).
 */
export function resolveApproval(id: string, decision: 'approve' | 'reject' | 'always', reason?: string): boolean {
  const p = pending.get(id);
  if (!p) return false;
  clearTimeout(p.timer);
  pending.delete(id);
  auditWrite({ event: 'ApprovalDecision', approval_id: id, tool: p.card.tool, input: p.card.input, decision, reason: reason ?? null });
  if (decision === 'always') {
    addPolicyRule(p.card.tool); // no-op (false) for never-allowable classes; still approves this one instance
    p.resolve({ behavior: 'allow', updatedInput: p.card.input });
  } else if (decision === 'approve') {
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
 * Gate for scheduled/headless runs: no human is watching, so ALL write
 * actions are denied outright — even policy-allowed ones. Scans observe
 * and alert; they never act (docs/07: scheduled runs queue, never bypass).
 */
export const readOnlyGate: CanUseTool = async (toolName, input) => {
  auditWrite({ event: 'ScheduledWriteDenied', tool: toolName, input });
  return {
    behavior: 'deny',
    message: `This is a scheduled read-only run: ${toolName} cannot execute here. Report the finding (or publish an alert) and note that the action needs a human-initiated chat session.`,
  };
};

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
    // standing rule: this action class was promoted to always-allow
    if (policyRules.some((r) => r.tool === toolName)) {
      auditWrite({ event: 'AutoApprovedByPolicy', tool: toolName, input });
      return { behavior: 'allow', updatedInput: input };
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
