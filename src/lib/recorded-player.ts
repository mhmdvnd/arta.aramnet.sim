import { applyRecordedPlan } from './prices';
import { planRecordedQuote, type DeltaMemory } from './recorded-quote';
import { loadRecordedSession, type RecordedEvent, type RecordedSession } from './recorded-session';
import { findProduct, getState } from './store';

interface PlayerState {
  timer: ReturnType<typeof setTimeout> | null;
  index: number;
  /** The event at `index` has already waited out its delay. */
  delaySpent: boolean;
  lastDelta: Record<number, DeltaMemory>;
}

const globalForPlayer = globalThis as unknown as { __aramnetRecorded?: PlayerState };

function player(): PlayerState {
  globalForPlayer.__aramnetRecorded ??= { timer: null, index: 0, delaySpent: false, lastDelta: {} };
  return globalForPlayer.__aramnetRecorded;
}

function recordedWanted(): boolean {
  const { settings } = getState();
  return settings.tickerEnabled && settings.tickerMode === 'RECORDED';
}

/** Starts or stops the production-clock player. The 1 s pass calls this. */
export function syncRecordedPlayer(): void {
  try {
    if (!recordedWanted()) {
      stopRecordedPlayer();
      return;
    }
    if (player().timer) return;
    pump();
  } catch (err: unknown) {
    console.error('[aramnet-sim] recorded ticker', err);
    stopRecordedPlayer();
  }
}

export function stopRecordedPlayer(): void {
  const state = player();
  if (state.timer) clearTimeout(state.timer);
  state.timer = null;
  state.index = 0;
  state.delaySpent = false;
  state.lastDelta = {};
}

function pump(): void {
  if (!recordedWanted()) {
    stopRecordedPlayer();
    return;
  }
  const session = loadRecordedSession();
  const state = player();
  while (state.index < session.events.length) {
    const event = session.events[state.index];
    if (event.delayMs > 0 && !state.delaySpent) {
      state.delaySpent = true;
      arm(event.delayMs);
      return;
    }
    state.delaySpent = false;
    state.index += 1;
    try {
      applyEvent(event, session);
    } catch (err: unknown) {
      console.error('[aramnet-sim] recorded event', event.productId, err);
    }
  }
  state.index = 0;
  state.delaySpent = false;
  arm(session.loopDelayMs);
}

function arm(ms: number): void {
  const state = player();
  state.timer = setTimeout(() => {
    state.timer = null;
    pump();
  }, ms);
  state.timer.unref();
}

function applyEvent(event: RecordedEvent, session: RecordedSession): void {
  const product = findProduct(event.productId);
  if (!product?.isActive) return;
  const state = player();
  const now = Date.now();
  const plan = planRecordedQuote(
    { p: product.buy.p, last: product.buy.lp },
    { p: product.sell.p, last: product.sell.lp },
    event,
    {
      step: session.steps[String(event.productId)] ?? 1,
      spread: session.spreads[String(event.productId)] ?? 1,
    },
    Math.random,
    state.lastDelta[event.productId] ?? null,
    now,
    session.pairWindowMs,
  );
  if (plan.memory) state.lastDelta[event.productId] = plan.memory;
  applyRecordedPlan(product, plan);
}
