import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { planRecordedQuote } from './recorded-quote';
import { parseRecordedSession } from './recorded-session';

const down = () => 0;
const up = () => 0.9;

describe('planRecordedQuote', () => {
  it('keeps both sides when the recording did not move them', () => {
    const plan = planRecordedQuote(
      { p: 200, last: null },
      { p: 100, last: null },
      { buyOpen: true, sellOpen: true, buyChanged: false, sellChanged: false },
      { step: 10, spread: 100 },
      up,
      null,
      0,
    );
    assert.deepEqual(plan.buy, { action: 'keep' });
    assert.deepEqual(plan.sell, { action: 'keep' });
    assert.equal(plan.memory, null);
  });

  it('steps the changed side down when random is below one half', () => {
    const plan = planRecordedQuote(
      { p: 2_000_000, last: null },
      { p: 1_000_000, last: null },
      { buyOpen: true, sellOpen: true, buyChanged: true, sellChanged: false },
      { step: 100_000, spread: 1_040_000 },
      down,
      null,
      1_000,
    );
    assert.deepEqual(plan.buy, { action: 'update', p: 1_900_000 });
    assert.deepEqual(plan.sell, { action: 'keep' });
    assert.deepEqual(plan.memory, { at: 1_000, delta: -100_000 });
  });

  it('reuses the step for the other side inside the pair window', () => {
    const first = planRecordedQuote(
      { p: 2_000_000, last: null },
      { p: 1_000_000, last: null },
      { buyOpen: true, sellOpen: true, buyChanged: true, sellChanged: false },
      { step: 100_000, spread: 1_040_000 },
      down,
      null,
      1_000,
    );
    const second = planRecordedQuote(
      { p: 1_900_000, last: null },
      { p: 1_000_000, last: null },
      { buyOpen: true, sellOpen: true, buyChanged: false, sellChanged: true },
      { step: 100_000, spread: 1_040_000 },
      up,
      first.memory,
      1_400,
    );
    assert.deepEqual(second.sell, { action: 'update', p: 900_000 });
    assert.equal(second.memory?.delta, -100_000);
  });

  it('draws a new sign after the pair window', () => {
    const plan = planRecordedQuote(
      { p: 2_000_000, last: null },
      { p: 1_000_000, last: null },
      { buyOpen: true, sellOpen: true, buyChanged: false, sellChanged: true },
      { step: 100_000, spread: 1_040_000 },
      up,
      { at: 1_000, delta: -100_000 },
      1_600,
    );
    assert.deepEqual(plan.sell, { action: 'update', p: 1_100_000 });
    assert.equal(plan.memory?.delta, 100_000);
  });

  it('raises buy by the spread when a step would put it at or below sell', () => {
    const plan = planRecordedQuote(
      { p: 1_100_000, last: null },
      { p: 1_000_000, last: null },
      { buyOpen: true, sellOpen: true, buyChanged: false, sellChanged: true },
      { step: 200_000, spread: 50_000 },
      up,
      null,
      0,
    );
    assert.deepEqual(plan.sell, { action: 'update', p: 1_200_000 });
    assert.deepEqual(plan.buy, { action: 'update', p: 1_250_000 });
  });

  it('reopens a closed side from its last live price', () => {
    const plan = planRecordedQuote(
      { p: -1, last: 2_000_000 },
      { p: 1_000_000, last: null },
      { buyOpen: true, sellOpen: true, buyChanged: true, sellChanged: false },
      { step: 100_000, spread: 1_040_000 },
      up,
      null,
      0,
    );
    assert.deepEqual(plan.buy, { action: 'update', p: 2_100_000 });
    assert.deepEqual(plan.sell, { action: 'keep' });
  });

  it('closes a live side the recording shut', () => {
    const plan = planRecordedQuote(
      { p: 200, last: null },
      { p: 100, last: null },
      { buyOpen: false, sellOpen: false, buyChanged: false, sellChanged: false },
      { step: 10, spread: 100 },
      up,
      null,
      0,
    );
    assert.deepEqual(plan.buy, { action: 'close' });
    assert.deepEqual(plan.sell, { action: 'close' });
  });
});

describe('recorded session file', () => {
  it('keeps the 2026-12-02 clock and a step smaller than the spread', () => {
    const file = path.join(process.cwd(), 'data', 'recorded-session.json');
    const session = parseRecordedSession(JSON.parse(fs.readFileSync(file, 'utf8')));
    assert.equal(session.events.length, 7834);
    assert.equal(session.pairWindowMs, 500);
    assert.deepEqual(
      session.events.slice(0, 3).map((event) => [event.delayMs, event.productId, event.buyOpen, event.sellOpen]),
      [
        [0, 8, false, false],
        [0, 7, false, false],
        [0, 9, false, false],
      ],
    );
    for (const id of ['1', '2', '4', '5', '6', '7', '8', '9', '14']) {
      assert.ok(session.steps[id] > 0);
      assert.ok(session.spreads[id] > session.steps[id]);
    }
    const maxDelay = session.events.reduce((max, event) => Math.max(max, event.delayMs), 0);
    assert.equal(maxDelay, 220_174);
  });
});
