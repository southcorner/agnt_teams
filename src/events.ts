/**
 * Lightweight event bus (docs/03-collaboration.md, mechanism 2).
 *
 * Phase 3 form: an append-only JSONL log. Connectors publish domain events
 * (order.fulfilled, order.delivered, …); agents and the Chief-of-Staff read
 * them via the swarm-bus tool. Postgres outbox replaces this when the real
 * connectors land.
 */
import fs from 'node:fs';
import path from 'node:path';

export interface SwarmEvent {
  ts: string;
  type: string;
  publisher: string;
  payload: Record<string, unknown>;
}

const EVENTS_FILE = path.resolve(process.cwd(), 'data', 'events.jsonl');

export function publishEvent(type: string, publisher: string, payload: Record<string, unknown>): SwarmEvent {
  const event: SwarmEvent = { ts: new Date().toISOString(), type, publisher, payload };
  fs.mkdirSync(path.dirname(EVENTS_FILE), { recursive: true });
  fs.appendFileSync(EVENTS_FILE, JSON.stringify(event) + '\n');
  return event;
}

export function readEvents(opts: { type?: string; limit?: number } = {}): SwarmEvent[] {
  let lines: string[];
  try {
    lines = fs.readFileSync(EVENTS_FILE, 'utf8').trim().split('\n').filter(Boolean);
  } catch {
    return [];
  }
  let events = lines.map((l) => JSON.parse(l) as SwarmEvent);
  if (opts.type) events = events.filter((e) => e.type === opts.type);
  events.reverse(); // newest first
  return events.slice(0, opts.limit ?? 50);
}
