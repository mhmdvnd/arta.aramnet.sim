/** One product's prices. A value `<= 0` is closed or expired and is not moved. */
export interface Quote {
  buy: number;
  sell: number;
  base?: number;
}

/**
 * Move every live price by one uniform draw in ±`stepPercent`.
 * Buy and sell share that draw.
 *
 * Wire `buy` is what the gallery pays (the dealer's sell) and must stay
 * strictly above wire `sell` (the dealer's buy). Arta stores those swapped
 * and skips the whole quote when its buy column is above its sell column.
 * `random` returns a number in `[0, 1)` — pass a fake in tests.
 */
export function walkQuote(quote: Quote, stepPercent: number, random: () => number = Math.random): Quote {
  const span = Math.abs(stepPercent) / 100;
  const factor = 1 + (random() * 2 - 1) * span;
  let buy = moveLive(quote.buy, factor);
  const sell = moveLive(quote.sell, factor);
  if (buy > 0 && sell > 0 && buy <= sell) buy = sell + 1;
  const next: Quote = { buy, sell };
  if (quote.base !== undefined) next.base = moveLive(quote.base, factor);
  return next;
}

function moveLive(price: number, factor: number): number {
  if (!(price > 0) || !Number.isFinite(factor)) return price;
  const moved = Math.round(price * factor);
  return Math.max(1, moved);
}
