import crypto from 'node:crypto';
import { commit, getState } from './store';
import type { CallbackAttempt, Customer, SimOrder } from './types';

const CALLBACK_TIMEOUT_MS = 10_000;
const RETRY_DELAY_MS = 5_000;
const SECOND_COPY_DELAY_MS = 1_000;
const MAX_RESPONSE_CHARS = 300;
/** Sim placeholder header, used only when the «امضای callback» assumption is on. */
export const SIGNATURE_HEADER = 'X-Aramnet-Signature';

/** Queues the final-status callback (twice when the customer's «ارسال دوباره» is on). */
export function queueCallback(order: SimOrder, customer: Customer, status: string): void {
  const now = Date.now();
  order.pendingCallbacks.push({ status, dueAt: new Date(now).toISOString(), attempt: 0 });
  if (customer.callbackTwice) {
    order.pendingCallbacks.push({ status, dueAt: new Date(now + SECOND_COPY_DELAY_MS).toISOString(), attempt: 0 });
  }
  commit();
}

function buildBody(order: SimOrder, status: string): string {
  // Vendor example: `{"order_id":"{ORDER_ID}","status":"APPROVED"}`.
  const body: Record<string, unknown> = { order_id: String(order.orderId), status };
  if (getState().settings.vendor.echoDescription) body.description = order.description;
  return JSON.stringify(body);
}

async function deliver(order: SimOrder, customer: Customer, status: string): Promise<boolean> {
  const { vendor } = getState().settings;
  const body = buildBody(order, status);
  const attempt: CallbackAttempt = {
    at: new Date().toISOString(),
    url: customer.callbackUrl,
    body,
    httpStatus: null,
    response: '',
  };
  if (!customer.callbackUrl) {
    attempt.response = 'no callback URL set for this customer';
    order.callbacks.push(attempt);
    return true; // nothing to retry
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (vendor.callbackSigning === 'HMAC_SHA256') {
    headers[SIGNATURE_HEADER] = crypto.createHmac('sha256', vendor.callbackSecret).update(body).digest('hex');
  }
  let ok = false;
  try {
    const res = await fetch(customer.callbackUrl, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(CALLBACK_TIMEOUT_MS),
    });
    attempt.httpStatus = res.status;
    attempt.response = (await res.text()).slice(0, MAX_RESPONSE_CHARS);
    ok = res.ok;
  } catch (err) {
    attempt.response = err instanceof Error ? err.message : String(err);
  }
  order.callbacks.push(attempt);
  return ok;
}

/** Sends every due callback once; failures are re-queued up to `callbackRetries`. */
export async function flushCallbacks(): Promise<void> {
  const state = getState();
  const now = Date.now();
  const jobs: Promise<void>[] = [];
  for (const order of state.orders) {
    const due = order.pendingCallbacks.filter((p) => Date.parse(p.dueAt) <= now);
    if (due.length === 0) continue;
    // Remove before sending so an overlapping flush never sends the same item.
    order.pendingCallbacks = order.pendingCallbacks.filter((p) => !due.includes(p));
    const customer = state.customers.find((c) => c.id === order.customerId);
    if (!customer) continue;
    for (const item of due) {
      jobs.push(
        deliver(order, customer, item.status).then((ok) => {
          if (!ok && item.attempt < state.settings.vendor.callbackRetries) {
            order.pendingCallbacks.push({
              status: item.status,
              dueAt: new Date(Date.now() + RETRY_DELAY_MS).toISOString(),
              attempt: item.attempt + 1,
            });
          }
        }),
      );
    }
  }
  if (jobs.length === 0) return;
  commit();
  await Promise.all(jobs);
  commit();
}
