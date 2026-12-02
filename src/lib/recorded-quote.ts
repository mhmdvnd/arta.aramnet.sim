/** How long two sides of one product share one random step. */
export const PAIR_WINDOW_MS = 500;

export interface DeltaMemory {
  at: number;
  delta: number;
}

export interface RecordedProfile {
  /** Usual absolute move, in rial. */
  step: number;
  /** Usual wire buy − wire sell, in rial. Used only when a step would cross. */
  spread: number;
}

export interface SideNow {
  /** Live price, or `<= 0` when closed or expired. */
  p: number;
  /** Last live price. The step starts from this when the side is closed. */
  last: number | null;
}

export interface RecordedFlags {
  buyOpen: boolean;
  sellOpen: boolean;
  buyChanged: boolean;
  sellChanged: boolean;
}

export type SidePlan = { action: 'keep' } | { action: 'close' } | { action: 'update'; p: number };

export interface RecordedPlan {
  buy: SidePlan;
  sell: SidePlan;
  memory: DeltaMemory | null;
}

/**
 * One recorded event, with a new amount.
 * `random` in `[0, 1)` picks the sign: below 0.5 steps down. A second move on
 * the same product inside `pairWindowMs` reuses that step so the spread holds.
 * Wire buy stays above wire sell.
 */
export function planRecordedQuote(
  buy: SideNow,
  sell: SideNow,
  flags: RecordedFlags,
  profile: RecordedProfile,
  random: () => number,
  memory: DeltaMemory | null,
  nowMs: number,
  pairWindowMs = PAIR_WINDOW_MS,
): RecordedPlan {
  const step = Math.max(1, Math.round(profile.step));
  const spread = Math.max(1, Math.round(profile.spread));
  const priceMove = (flags.buyOpen && flags.buyChanged) || (flags.sellOpen && flags.sellChanged);

  let nextMemory = memory;
  let delta = 0;
  if (priceMove) {
    if (memory && nowMs - memory.at <= pairWindowMs) {
      delta = memory.delta;
    } else {
      delta = (random() < 0.5 ? -1 : 1) * step;
      nextMemory = { at: nowMs, delta };
    }
  }

  let nextBuy = basePrice(buy);
  let nextSell = basePrice(sell);
  if (flags.buyOpen && flags.buyChanged && nextBuy !== null) nextBuy += delta;
  if (flags.sellOpen && flags.sellChanged && nextSell !== null) nextSell += delta;
  if (flags.buyOpen && nextBuy === null && nextSell !== null) nextBuy = nextSell + spread;
  if (flags.sellOpen && nextSell === null && nextBuy !== null) nextSell = Math.max(1, nextBuy - spread);

  if (nextBuy !== null) nextBuy = Math.max(1, Math.round(nextBuy));
  if (nextSell !== null) nextSell = Math.max(1, Math.round(nextSell));
  if (flags.buyOpen && flags.sellOpen && nextBuy !== null && nextSell !== null && nextBuy <= nextSell) {
    nextBuy = nextSell + spread;
  }

  return {
    buy: planSide(flags.buyOpen, buy.p, nextBuy),
    sell: planSide(flags.sellOpen, sell.p, nextSell),
    memory: priceMove ? nextMemory : memory,
  };
}

function basePrice(side: SideNow): number | null {
  if (side.p > 0) return side.p;
  if (side.last !== null && side.last > 0) return side.last;
  return null;
}

function planSide(open: boolean, current: number, next: number | null): SidePlan {
  if (!open) return current > 0 ? { action: 'close' } : { action: 'keep' };
  if (next === null || (current > 0 && current === next)) return { action: 'keep' };
  return { action: 'update', p: next };
}
