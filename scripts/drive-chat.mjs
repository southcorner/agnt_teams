/**
 * Drives the chat endpoint like the browser would, auto-deciding approvals.
 * Usage: node scripts/drive-chat.mjs "<question>" [approve|reject]
 */
const [, , question, decision = 'approve'] = process.argv;
const base = 'http://localhost:3141';

const resp = await fetch(`${base}/api/chat`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ message: question }),
});
const reader = resp.body.getReader();
const decoder = new TextDecoder();
let buf = '';
while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  buf += decoder.decode(value, { stream: true });
  const events = buf.split('\n\n');
  buf = events.pop();
  for (const evt of events) {
    const line = evt.split('\n').find((l) => l.startsWith('data: '));
    if (!line) continue;
    const data = JSON.parse(line.slice(6));
    if (data.type === 'activity') console.log(`  [activity] ${data.label}`);
    else if (data.type === 'approval_request') {
      console.log(`  [APPROVAL REQUESTED] ${data.tool} ${JSON.stringify(data.input)}`);
      console.log(`  → auto-${decision}`);
      await fetch(`${base}/api/approvals/${data.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, reason: decision === 'reject' ? 'testing the rejection path' : undefined }),
      });
    } else if (data.type === 'approval_resolved') console.log(`  [approval ${data.id.slice(0, 8)} → ${data.decision}]`);
    else if (data.type === 'done') {
      console.log('\n===== FINAL ANSWER =====\n' + data.result);
      console.log(`\n(${(data.durationMs / 1000).toFixed(1)}s, $${(data.costUsd ?? 0).toFixed(4)})`);
    } else if (data.type === 'error') console.log('ERROR: ' + data.message);
  }
}
