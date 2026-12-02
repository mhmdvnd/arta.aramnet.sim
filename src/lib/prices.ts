import { getHub } from './hub';
import { walkQuote } from './price-walk';
import type { RecordedPlan } from './recorded-quote';
import { channelFor, commit, findProduct, getState, nowSec } from './store';
import type { PriceSide, Product, Side, TickType } from './types';

const EXTEND_FALLBACK_SEC = 60;
const MIN_PRICE = 1;

export const PRICE_EVENT = 'external.price.changed';

/** Wire form of one side, as in the snapshot: `{p, v, e, r, t}`. */
function wireSide(side: PriceSide, at: number): Record<string, number | string | null> {
  return {
    p: side.p,
    v: side.v,
    e: side.e,
    r: side.e === null ? null : Math.max(0, side.e - at),
    t: side.t,
  };
}

/** Currency code of the feed (setting; real service: IRR). */
function currencyCode(): string {
  return getState().settings.vendor.currencyCode.trim().toUpperCase() || 'IRR';
}

/**
 * Snapshot as the real service sends it (2026-11-28): per product
 * `product_id, buy, sell, product_name, currency` — the product-level
 * `currency` is not on the vendor page but is always present.
 */
export function buildSnapshot() {
  const at = nowSec();
  const currency = currencyCode();
  return {
    products: getState()
      .products.filter((p) => p.isActive)
      .map((p) => ({
        product_id: p.id,
        buy: wireSide(p.buy, at),
        sell: wireSide(p.sell, at),
        product_name: p.title,
        currency,
      })),
  };
}

/**
 * Tick payload: `{product_id, price_type, p, v, e, r, t, c?, lp?, le?}`; `r` is
 * seconds left at publish; `c` only when the currency is not IRR (vendor page).
 */
export function buildTick(product: Product, sideName: Side, overrideT?: TickType) {
  const side = product[sideName];
  const tick: Record<string, number | string | null> = {
    product_id: product.id,
    price_type: sideName,
    ...wireSide(side, side.publishedAt),
  };
  if (overrideT) tick.t = overrideT;
  const currency = currencyCode();
  if (currency !== 'IRR') tick.c = currency;
  if (side.lp !== null) tick.lp = side.lp;
  if (side.le !== null) tick.le = side.le;
  return tick;
}

/** Publishes one tick to every active customer's channel (no price groups in the sim). */
export function publishTick(product: Product, sideName: Side, overrideT?: TickType): number {
  const hub = getHub();
  if (!hub || !product.isActive) return 0;
  const tick = buildTick(product, sideName, overrideT);
  return getState()
    .customers.filter((c) => c.isActive)
    .reduce((sent, c) => sent + hub.publish(channelFor(c), PRICE_EVENT, tick), 0);
}

export interface SideChange {
  productId: number;
  side: Side;
  t: TickType;
  /** Required for `u`. */
  p?: number;
}

/** Applies one change, bumps `v`, saves and pushes the tick. Returns an error text or null. */
export function changeSide({ productId, side: sideName, t, p }: SideChange): string | null {
  const product = findProduct(productId);
  if (!product) return 'product not found';
  const side = product[sideName];
  const at = nowSec();
  const ttl = getState().settings.priceTtlSec;

  switch (t) {
    case 'u': {
      if (p === undefined || !Number.isFinite(p) || p < MIN_PRICE) return 'p must be > 0';
      side.p = Math.round(p);
      side.e = ttl > 0 ? at + ttl : null;
      side.lp = null;
      side.le = null;
      break;
    }
    case 'tr': {
      if (side.p <= 0) return 'cannot extend a closed or expired side';
      side.e = at + (ttl > 0 ? ttl : EXTEND_FALLBACK_SEC);
      break;
    }
    case 'e':
    case 'ec':
    case 'm':
    case 'cc': {
      if (side.p > 0) {
        side.lp = side.p;
        side.le = side.e;
      }
      side.p = t === 'e' || t === 'ec' ? 0 : -1;
      side.e = null;
      break;
    }
  }
  side.t = t;
  side.v += 1;
  side.publishedAt = at;
  commit();
  publishTick(product, sideName);
  if (t === 'u') publishTrEcho(product, sideName);
  return null;
}

/**
 * Real feed (2026-11-28): right after a new sell price (`u`), a `tr` tick with
 * the same `p`, `v` and `e` follows. The stored side keeps `t = u` (the real
 * snapshot shows `u`). Arta must drop it as an old version.
 */
function publishTrEcho(product: Product, sideName: Side): void {
  if (sideName !== 'sell' || !getState().settings.trEchoAfterUpdate) return;
  publishTick(product, sideName, 'tr');
}

/** Expires every live side whose `e` has passed (publishes `t = e`). */
export function expireDueSides(): void {
  const at = nowSec();
  for (const product of getState().products) {
    for (const sideName of ['buy', 'sell'] as const) {
      const side = product[sideName];
      if (side.p > 0 && side.e !== null && side.e <= at) {
        changeSide({ productId: product.id, side: sideName, t: 'e' });
      }
    }
  }
}

/** Auto ticker: every active product, one shared ± step % on its live sides. Wire buy stays above wire sell. */
export function randomWalkTick(random: () => number = Math.random): void {
  const { products, settings } = getState();
  const at = nowSec();
  const ttl = settings.priceTtlSec;
  const publishes: { product: Product; side: Side }[] = [];

  for (const product of products) {
    if (!product.isActive) continue;
    const buyLive = product.buy.p > 0;
    const sellLive = product.sell.p > 0;
    if (!buyLive && !sellLive) continue;

    const next = walkQuote({ buy: product.buy.p, sell: product.sell.p }, settings.tickerStepPercent, random);
    const buyChanged = buyLive && next.buy !== product.buy.p;
    const sellChanged = sellLive && next.sell !== product.sell.p;
    if (!buyChanged && !sellChanged) continue;

    const order = tickOrder(product.buy.p, product.sell.p, next.buy, next.sell);
    if (buyChanged) writeLivePrice(product.buy, next.buy, at, ttl);
    if (sellChanged) writeLivePrice(product.sell, next.sell, at, ttl);

    for (const side of order) {
      if (side === 'buy' ? buyChanged : sellChanged) publishes.push({ product, side });
    }
  }

  if (publishes.length === 0) return;
  commit();
  for (const item of publishes) publishTick(item.product, item.side);
  for (const item of publishes) publishTrEcho(item.product, item.side);
}

/**
 * Order the two ticks so each one, mixed with the other side's previous price,
 * still has wire buy >= wire sell. Arta ingests both columns on every tick and
 * skips the quote when its buy column is above its sell column.
 */
function tickOrder(oldBuy: number, oldSell: number, newBuy: number, newSell: number): readonly Side[] {
  const buyFirstKeepsSpread = newBuy >= oldSell;
  const sellFirstKeepsSpread = oldBuy >= newSell;
  if (buyFirstKeepsSpread && !sellFirstKeepsSpread) return ['buy', 'sell'];
  if (sellFirstKeepsSpread && !buyFirstKeepsSpread) return ['sell', 'buy'];
  return newBuy >= oldBuy ? ['buy', 'sell'] : ['sell', 'buy'];
}

/** Publishes the plan for one recorded event. Closes use `cc` (closed upstream). */
export function applyRecordedPlan(product: Product, plan: RecordedPlan): void {
  const updates: { side: Side; p: number }[] = [];
  const closes: Side[] = [];
  for (const side of ['buy', 'sell'] as const) {
    const action = plan[side];
    if (action.action === 'update') updates.push({ side, p: action.p });
    else if (action.action === 'close') closes.push(side);
  }

  for (const side of updateOrder(product, updates)) {
    const update = updates.find((item) => item.side === side);
    if (!update) continue;
    const error = changeSide({ productId: product.id, side, t: 'u', p: update.p });
    if (error) console.error(`[aramnet-sim] recorded ${product.id} ${side}: ${error}`);
  }
  for (const side of closes) {
    const error = changeSide({ productId: product.id, side, t: 'cc' });
    if (error) console.error(`[aramnet-sim] recorded ${product.id} ${side}: ${error}`);
  }
}

function updateOrder(product: Product, updates: { side: Side; p: number }[]): readonly Side[] {
  const buy = updates.find((item) => item.side === 'buy');
  const sell = updates.find((item) => item.side === 'sell');
  if (buy && sell && product.buy.p > 0 && product.sell.p > 0) {
    return tickOrder(product.buy.p, product.sell.p, buy.p, sell.p);
  }
  if (buy && sell) return ['buy', 'sell'];
  return updates.map((item) => item.side);
}

function writeLivePrice(side: PriceSide, price: number, at: number, ttl: number): void {
  side.p = price;
  side.e = ttl > 0 ? at + ttl : null;
  side.lp = null;
  side.le = null;
  side.t = 'u';
  side.v += 1;
  side.publishedAt = at;
}
