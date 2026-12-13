import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isOnStep } from './order-step';

describe('isOnStep', () => {
  it('accepts everything when no step is set', () => {
    assert.equal(isOnStep(0.2308508099, null), true);
  });

  it('accepts whole multiples of a mesghal step', () => {
    assert.equal(isOnStep(0.24, 0.01), true);
    assert.equal(isOnStep(1, 0.01), true);
  });

  it('rejects an amount between two steps', () => {
    assert.equal(isOnStep(0.2308508099, 0.01), false);
    assert.equal(isOnStep(0.25, 0.5), false);
  });

  it('accepts halves for a gram step of 0.5', () => {
    assert.equal(isOnStep(2.5, 0.5), true);
  });
});
