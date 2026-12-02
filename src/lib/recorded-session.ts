import fs from 'node:fs';
import path from 'node:path';

/** One production row: wait `delayMs`, then this product's open flags and which prices moved. */
export interface RecordedEvent {
  delayMs: number;
  productId: number;
  buyOpen: boolean;
  sellOpen: boolean;
  buyChanged: boolean;
  sellChanged: boolean;
}

export interface RecordedSession {
  pairWindowMs: number;
  loopDelayMs: number;
  steps: Record<string, number>;
  spreads: Record<string, number>;
  events: RecordedEvent[];
}

const globalForSession = globalThis as unknown as { __aramnetRecordedSession?: RecordedSession };

/** Tuple written by `scripts/build-recorded-session.mjs`. */
type RawEvent = [number, number, number, number, number, number];

export function parseRecordedSession(value: unknown): RecordedSession {
  if (!value || typeof value !== 'object') throw new Error('recorded session is not an object');
  const raw = value as {
    pairWindowMs?: unknown;
    loopDelayMs?: unknown;
    steps?: unknown;
    spreads?: unknown;
    events?: unknown;
  };
  const pairWindowMs = positiveNumber(raw.pairWindowMs, 'pairWindowMs');
  const loopDelayMs = positiveNumber(raw.loopDelayMs, 'loopDelayMs');
  const steps = positiveMap(raw.steps, 'steps');
  const spreads = positiveMap(raw.spreads, 'spreads');
  if (!Array.isArray(raw.events) || raw.events.length === 0) throw new Error('recorded session has no events');
  const events = raw.events.map((item, index) => parseEvent(item, index));
  return { pairWindowMs, loopDelayMs, steps, spreads, events };
}

export function loadRecordedSession(): RecordedSession {
  if (!globalForSession.__aramnetRecordedSession) {
    const file = path.join(process.cwd(), 'data', 'recorded-session.json');
    globalForSession.__aramnetRecordedSession = parseRecordedSession(JSON.parse(fs.readFileSync(file, 'utf8')));
  }
  return globalForSession.__aramnetRecordedSession;
}

function parseEvent(value: unknown, index: number): RecordedEvent {
  if (!Array.isArray(value) || value.length !== 6) throw new Error(`event ${index} is not a 6-tuple`);
  const [delayMs, productId, buyOpen, sellOpen, buyChanged, sellChanged] = value as RawEvent;
  if (!Number.isInteger(delayMs) || delayMs < 0) throw new Error(`event ${index} has a bad delay`);
  if (!Number.isInteger(productId)) throw new Error(`event ${index} has a bad product`);
  return {
    delayMs,
    productId,
    buyOpen: flag(buyOpen, index, 'buyOpen'),
    sellOpen: flag(sellOpen, index, 'sellOpen'),
    buyChanged: flag(buyChanged, index, 'buyChanged'),
    sellChanged: flag(sellChanged, index, 'sellChanged'),
  };
}

function flag(value: number, index: number, name: string): boolean {
  if (value !== 0 && value !== 1) throw new Error(`event ${index} ${name} is not 0 or 1`);
  return value === 1;
}

function positiveNumber(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) throw new Error(`${name} must be > 0`);
  return value;
}

function positiveMap(value: unknown, name: string): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${name} must be an object`);
  const out: Record<string, number> = {};
  for (const [key, step] of Object.entries(value)) {
    if (typeof step !== 'number' || !Number.isFinite(step) || step <= 0) throw new Error(`${name}.${key} must be > 0`);
    out[key] = step;
  }
  return out;
}
