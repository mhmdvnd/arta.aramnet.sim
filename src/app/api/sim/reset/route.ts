import { simResult } from '@/lib/sim-response';
import { resetState } from '@/lib/store';
import { resetRateLimits } from '@/lib/wire';

/** «بازنشانی کامل»: seed products + customers, clear orders, log and rate-limit counters. */
export function POST() {
  resetState();
  resetRateLimits();
  return simResult();
}
