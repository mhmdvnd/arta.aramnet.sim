/**
 * Build data/recorded-session.json from a production external_pair_price export.
 * Stores timing and per-product step/spread only — not the rial path.
 *
 * Wire buy is the higher number (Arta's sell). Wire sell is the lower number (Arta's buy).
 *
 * Usage: node scripts/build-recorded-session.mjs [csv path]
 */
import fs from 'node:fs';
import path from 'node:path';

const csvPath =
  process.argv[2] ??
  path.resolve(
    import.meta.dirname,
    '../../analysis/aramnet-prod-logs-2026-12-02/db-prices.csv',
  );
const outPath = path.resolve(import.meta.dirname, '../data/recorded-session.json');

const text = fs.readFileSync(csvPath, 'utf8');
const lines = text.split(/\r?\n/).filter((line) => line.length > 0);
const header = lines[0].split(',');
const col = (name) => {
  const index = header.indexOf(name);
  if (index < 0) throw new Error(`missing column ${name}`);
  return index;
};
const I = {
  at: col('effective_at'),
  id: col('external_item_id'),
  rawBuy: col('raw_buy_price'),
  rawSell: col('raw_sell_price'),
  buy: col('buy_price'),
  sell: col('sell_price'),
  buyOpen: col('is_buy_open'),
  sellOpen: col('is_sell_open'),
};

function rial(raw, toman) {
  if (raw !== undefined && raw !== '') {
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  if (toman !== undefined && toman !== '') {
    const n = Number(toman);
    if (Number.isFinite(n)) return Math.round(n * 10);
  }
  return null;
}

function lowerMedian(values) {
  if (values.length === 0) return 1;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

const rows = lines.slice(1).map((line, index) => {
  const c = line.split(',');
  const at = Date.parse(c[I.at]);
  if (!Number.isFinite(at)) throw new Error(`bad time on data row ${index + 1}`);
  return {
    at,
    id: Number(c[I.id]),
    rawBuy: rial(c[I.rawBuy], c[I.buy]),
    rawSell: rial(c[I.rawSell], c[I.sell]),
    buyOpen: c[I.buyOpen] === 'true',
    sellOpen: c[I.sellOpen] === 'true',
    order: index,
  };
});
rows.sort((a, b) => a.at - b.at || a.order - b.order);

const sessionStart = rows[0].at;
/** @type {Map<number, { rawBuy: number | null, rawSell: number | null, buyOpen: boolean, sellOpen: boolean, seen: boolean }>} */
const prev = new Map();
/** @type {Map<number, number[]>} */
const steps = new Map();
/** @type {Map<number, number[]>} */
const spreads = new Map();
/** @type {Map<number, { buy: number, sell: number }>} */
const firstBoth = new Map();
/** @type {number[]} */
const events = [];

for (const row of rows) {
  const before = prev.get(row.id);
  const buyChanged =
    before !== undefined &&
    row.buyOpen &&
    before.rawBuy !== null &&
    row.rawBuy !== null &&
    row.rawBuy !== before.rawBuy;
  const sellChanged =
    before !== undefined &&
    row.sellOpen &&
    before.rawSell !== null &&
    row.rawSell !== null &&
    row.rawSell !== before.rawSell;
  if (buyChanged && before.rawBuy !== null && row.rawBuy !== null) {
    const list = steps.get(row.id) ?? [];
    list.push(Math.abs(row.rawBuy - before.rawBuy));
    steps.set(row.id, list);
  }
  if (sellChanged && before.rawSell !== null && row.rawSell !== null) {
    const list = steps.get(row.id) ?? [];
    list.push(Math.abs(row.rawSell - before.rawSell));
    steps.set(row.id, list);
  }
  if (
    row.buyOpen &&
    row.sellOpen &&
    row.rawBuy !== null &&
    row.rawSell !== null &&
    row.rawSell > row.rawBuy
  ) {
    const list = spreads.get(row.id) ?? [];
    list.push(row.rawSell - row.rawBuy);
    spreads.set(row.id, list);
    if (!firstBoth.has(row.id)) {
      // Sim wire: buy is the higher price, sell is the lower price.
      firstBoth.set(row.id, { buy: row.rawSell, sell: row.rawBuy });
    }
  }
  prev.set(row.id, {
    rawBuy: row.rawBuy,
    rawSell: row.rawSell,
    buyOpen: row.buyOpen,
    sellOpen: row.sellOpen,
    seen: true,
  });
}

const lateIds = [...new Set(rows.filter((row) => row.at > sessionStart).map((row) => row.id))].filter(
  (id) => rows.find((row) => row.id === id).at > sessionStart,
);

let previousAt = sessionStart;
for (const id of lateIds) {
  events.push([0, id, 0, 0, 0, 0]);
}

prev.clear();
for (const row of rows) {
  const before = prev.get(row.id);
  const buyChanged =
    before !== undefined &&
    row.buyOpen &&
    before.rawBuy !== null &&
    row.rawBuy !== null &&
    row.rawBuy !== before.rawBuy;
  const sellChanged =
    before !== undefined &&
    row.sellOpen &&
    before.rawSell !== null &&
    row.rawSell !== null &&
    row.rawSell !== before.rawSell;
  const delayMs = Math.max(0, row.at - previousAt);
  events.push([
    delayMs,
    row.id,
    row.buyOpen ? 1 : 0,
    row.sellOpen ? 1 : 0,
    buyChanged ? 1 : 0,
    sellChanged ? 1 : 0,
  ]);
  previousAt = row.at;
  prev.set(row.id, row);
}

const stepOut = {};
const spreadOut = {};
for (const [id, quote] of firstBoth) {
  stepOut[String(id)] = lowerMedian(steps.get(id) ?? []);
  spreadOut[String(id)] = lowerMedian(spreads.get(id) ?? [quote.buy - quote.sell]);
}

const session = {
  note: 'Timing from production external_pair_price 2026-12-02. Prices are not stored; the player draws a random step.',
  pairWindowMs: 500,
  loopDelayMs: 1000,
  steps: stepOut,
  spreads: spreadOut,
  events,
};

fs.writeFileSync(outPath, `${JSON.stringify(session)}\n`);

const delays = events.map((event) => event[0]);
const maxDelay = Math.max(...delays);
console.log(
  JSON.stringify(
    {
      outPath,
      rows: rows.length,
      events: events.length,
      syntheticCloses: lateIds,
      maxDelayMs: maxDelay,
      spanMs: rows[rows.length - 1].at - sessionStart,
      steps: stepOut,
      spreads: spreadOut,
      seedWire: Object.fromEntries([...firstBoth].map(([id, quote]) => [id, quote])),
    },
    null,
    2,
  ),
);
