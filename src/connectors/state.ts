/**
 * Mutable overlay state for the mock connectors.
 *
 * Fixture data is deterministic and read-only; anything a write-capable
 * agent changes (fulfilments, tracking numbers) lives in this overlay,
 * persisted to data/state.json so approved actions survive restarts.
 */
import fs from 'node:fs';
import path from 'node:path';

export interface FulfilmentRecord {
  status: 'shipped' | 'delivered';
  carrier: string;
  tracking: string;
  shippedAt: string;
  deliveredAt?: string;
}

interface OverlayState {
  fulfilments: Record<string, FulfilmentRecord>;
}

const STATE_FILE = path.resolve(process.cwd(), 'data', 'state.json');

function load(): OverlayState {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as OverlayState;
  } catch {
    return { fulfilments: {} };
  }
}

const state: OverlayState = load();

function save(): void {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

export function getFulfilment(orderId: string): FulfilmentRecord | undefined {
  return state.fulfilments[orderId];
}

export function setFulfilment(orderId: string, record: FulfilmentRecord): void {
  state.fulfilments[orderId] = record;
  save();
}

export function allFulfilments(): Record<string, FulfilmentRecord> {
  return state.fulfilments;
}
