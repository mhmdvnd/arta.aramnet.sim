import { flushCallbacks } from './callbacks';
import { decideDueOrders } from './orders';
import { expireDueSides, randomWalkTick } from './prices';
import { syncRecordedPlayer } from './recorded-player';
import { getState } from './store';

const globalForScheduler = globalThis as unknown as { __aramnetLastTickerAt?: number };

/** One scheduler pass, run every second by `server.ts`. */
export async function runSchedulerPass(): Promise<void> {
  const { settings } = getState();
  const now = Date.now();

  expireDueSides();

  const last = globalForScheduler.__aramnetLastTickerAt ?? 0;
  const intervalMs = Math.max(1, settings.tickerIntervalSec) * 1000;
  if (settings.tickerEnabled && settings.tickerMode === 'PERCENT' && now - last >= intervalMs) {
    globalForScheduler.__aramnetLastTickerAt = now;
    randomWalkTick();
  }
  syncRecordedPlayer();

  decideDueOrders();
  await flushCallbacks();
}
