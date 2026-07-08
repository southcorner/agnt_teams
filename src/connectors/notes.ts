/**
 * swarm-notes — the open working board (docs/03-collaboration.md, mechanism 3).
 *
 * While several agents work the same question in parallel, each posts key
 * findings here as it goes; the others (and the Chief of Staff at fusion
 * time) read the board instead of re-fetching or working blind. The board
 * is cleared at the start of every orchestrator run.
 */
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';

export interface WorkNote {
  ts: string;
  author: string;
  note: string;
}

let board: WorkNote[] = [];

export function clearNotes(): void {
  board = [];
}

const json = (data: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
});

const postNote = tool(
  'post_note',
  'Post a short finding to the shared working board so other agents working this question in parallel can build on it (e.g. "accounting: June revenue ₹21.35L, net margin 15.2%"). Post key numbers and conclusions as you find them — not raw data dumps.',
  {
    author: z.string().describe('Your agent name: sales | accounting | marketing | ecommerce | chief-of-staff'),
    note: z.string().describe('One or two sentences: the finding, with the key numbers'),
  },
  async (args) => {
    board.push({ ts: new Date().toISOString(), author: args.author, note: args.note });
    return json({ ok: true, notes_on_board: board.length });
  },
);

const readNotes = tool(
  'read_notes',
  'Read the shared working board: findings posted by agents working this question in parallel. Check it before duplicating a data fetch another agent already did, and when fusing results.',
  {},
  async () => json({ notes: board }),
  { annotations: { readOnlyHint: true } },
);

export const swarmNotesServer = createSdkMcpServer({
  name: 'swarm-notes',
  version: '0.1.0',
  tools: [postNote, readNotes],
});

export const swarmNotesToolNames = [
  'mcp__swarm-notes__post_note',
  'mcp__swarm-notes__read_notes',
];
