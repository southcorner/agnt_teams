/**
 * swarm-bus MCP server — read surface over the event bus so any agent
 * (and the Chief-of-Staff) can see what the swarm has done recently.
 */
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { readEvents } from '../events.js';

const getRecentEvents = tool(
  'get_recent_events',
  'Recent swarm events, newest first (order.fulfilled, order.delivered, …). Use to see what actions the swarm has taken and to include fulfilment activity in briefings.',
  {
    type: z.string().describe('Filter to one event type, e.g. order.fulfilled').optional(),
    limit: z.number().describe('Max events (default 20)').optional(),
  },
  async (args) => ({
    content: [{
      type: 'text' as const,
      text: JSON.stringify({ events: readEvents({ type: args.type, limit: args.limit ?? 20 }) }, null, 2),
    }],
  }),
  { annotations: { readOnlyHint: true } },
);

export const swarmBusServer = createSdkMcpServer({
  name: 'swarm-bus',
  version: '0.1.0',
  tools: [getRecentEvents],
});

export const swarmBusToolNames = ['mcp__swarm-bus__get_recent_events'];
