/**
 * swarm-bus MCP server — read surface over the event bus so any agent
 * (and the Chief-of-Staff) can see what the swarm has done recently.
 */
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { publishEvent, readEvents } from '../events.js';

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

const publishAlert = tool(
  'publish_alert',
  'Publish an alert to the swarm alert feed. Use ONLY for genuine, data-backed findings from a scan or analysis (threshold crossed, spike detected, deadline at risk). Every alert must cite the numbers that triggered it.',
  {
    severity: z.enum(['info', 'warning', 'critical']),
    agent: z.string().describe('Which agent found it: sales | accounting | marketing | ecommerce | support | finops | chief-of-staff'),
    title: z.string().describe('One-line alert headline with the key number'),
    detail: z.string().describe('2-3 sentences: what triggered it, the numbers, and the recommended action'),
  },
  async (args) => {
    publishEvent('alert', args.agent, { severity: args.severity, title: args.title, detail: args.detail });
    return { content: [{ type: 'text' as const, text: JSON.stringify({ ok: true }) }] };
  },
);

export const swarmBusServer = createSdkMcpServer({
  name: 'swarm-bus',
  version: '0.1.0',
  tools: [getRecentEvents, publishAlert],
});

export const swarmBusToolNames = ['mcp__swarm-bus__get_recent_events', 'mcp__swarm-bus__publish_alert'];
