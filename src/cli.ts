/**
 * Quick CLI: `npm run ask -- "Was last month profitable?"`
 * Streams activity to stderr, prints the final answer to stdout.
 * Write actions raise approval prompts in the terminal (y/N).
 */
import readline from 'node:readline/promises';
import { askSwarm } from './orchestrator.js';
import { makeApprovalGate, resolveApproval } from './approvals.js';

const question = process.argv.slice(2).join(' ').trim();
if (!question) {
  console.error('Usage: npm run ask -- "your question"');
  process.exit(1);
}

const rl = readline.createInterface({ input: process.stdin, output: process.stderr });

const gate = makeApprovalGate((card) => {
  void (async () => {
    console.error(`\n⚠ APPROVAL REQUIRED — ${card.tool}`);
    console.error(`  ${JSON.stringify(card.input)}`);
    const answer = (await rl.question('  Approve this action? (y/N) ')).trim().toLowerCase();
    resolveApproval(card.id, answer === 'y' || answer === 'yes' ? 'approve' : 'reject');
  })();
});

const q = askSwarm(question, { canUseTool: gate });
for await (const msg of q) {
  if (msg.type === 'assistant') {
    for (const block of msg.message.content) {
      if (block.type === 'tool_use') {
        console.error(`  [tool] ${block.name} ${JSON.stringify(block.input).slice(0, 120)}`);
      }
    }
  } else if (msg.type === 'result') {
    if (msg.subtype === 'success') {
      console.log('\n' + msg.result);
      console.error(`\n(${(msg.duration_ms / 1000).toFixed(1)}s, $${msg.total_cost_usd.toFixed(4)}, ${msg.num_turns} turns)`);
    } else {
      console.error(`Query failed: ${msg.subtype}`);
      process.exitCode = 1;
    }
  }
}
rl.close();
