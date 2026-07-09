/** Offline unit check of the approval gate: approve, reject, unknown-tool, and policy paths. */
import {
  makeApprovalGate, resolveApproval, listPendingApprovals,
  addPolicyRule, removePolicyRule, listPolicyRules, readOnlyGate,
} from '../src/approvals.js';

const results: string[] = [];
const assert = (cond: boolean, label: string) => {
  results.push(`${cond ? 'PASS' : 'FAIL'} ${label}`);
  if (!cond) process.exitCode = 1;
};

// 1. approve path
{
  const gate = makeApprovalGate((card) => {
    assert(listPendingApprovals().length === 1, 'card is pending after ask');
    resolveApproval(card.id, 'approve');
  });
  const r = await gate('mcp__storefront__create_shipment', { order_id: 'INV-1' }, { signal: new AbortController().signal });
  assert(r.behavior === 'allow', 'approved write returns allow');
}
// 2. reject path
{
  const gate = makeApprovalGate((card) => resolveApproval(card.id, 'reject', 'not today'));
  const r = await gate('mcp__storefront__mark_delivered', { order_id: 'INV-2' }, { signal: new AbortController().signal });
  assert(r.behavior === 'deny' && /not today/.test((r as { message: string }).message), 'rejected write returns deny with reason');
}
// 3. non-allowlisted tool → deny without asking
{
  let asked = false;
  const gate = makeApprovalGate(() => { asked = true; });
  const r = await gate('Bash', { command: 'rm -rf /' }, { signal: new AbortController().signal });
  assert(r.behavior === 'deny' && !asked, 'unknown tool denied without human prompt');
}
// 4. 'always' decision adds a standing rule; subsequent calls auto-approve without asking
{
  const gate = makeApprovalGate((card) => resolveApproval(card.id, 'always'));
  const r1 = await gate('mcp__storefront__create_shipment', { order_id: 'INV-3' }, { signal: new AbortController().signal });
  assert(r1.behavior === 'allow', 'always decision approves the instance');
  assert(listPolicyRules().some((r) => r.tool === 'mcp__storefront__create_shipment'), 'standing rule recorded');
  let asked = false;
  const gate2 = makeApprovalGate(() => { asked = true; });
  const r2 = await gate2('mcp__storefront__create_shipment', { order_id: 'INV-4' }, { signal: new AbortController().signal });
  assert(r2.behavior === 'allow' && !asked, 'policy-allowed write auto-approves without asking');
  removePolicyRule('mcp__storefront__create_shipment');
}
// 5. never-always classes: 'always' approves the instance but adds NO rule
{
  const gate = makeApprovalGate((card) => resolveApproval(card.id, 'always'));
  const r = await gate('mcp__support-desk__reply_ticket', { ticket_id: 'TKT-1', reply: 'hi' }, { signal: new AbortController().signal });
  assert(r.behavior === 'allow', 'never-always instance still approved');
  assert(!listPolicyRules().some((t) => t.tool === 'mcp__support-desk__reply_ticket'), 'no standing rule for never-always class');
}
// 6. read-only gate (scheduled runs) denies everything
{
  const r = await readOnlyGate('mcp__storefront__create_shipment', {}, { signal: new AbortController().signal });
  assert(r.behavior === 'deny', 'read-only gate denies writes');
}
assert(listPendingApprovals().length === 0, 'no pending approvals left');
console.log(results.join('\n'));
