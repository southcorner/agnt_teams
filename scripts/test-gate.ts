/** Offline unit check of the approval gate: approve, reject, and unknown-tool paths. */
import { makeApprovalGate, resolveApproval, listPendingApprovals } from '../src/approvals.js';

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
assert(listPendingApprovals().length === 0, 'no pending approvals left');
console.log(results.join('\n'));
