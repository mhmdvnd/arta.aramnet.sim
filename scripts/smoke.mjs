// Smoke check against a running sim: `npm run dev` in one shell, `npm run smoke` in another.
// Resets the sim, then: socket → auth → subscribe → snapshot → tick → orders (409, replay) → callback.
// The callback listener uses an OS-assigned free port on localhost.
import crypto from 'node:crypto';
import http from 'node:http';
import WebSocket from 'ws';

const BASE = process.env.SIM_URL ?? 'http://localhost:4200';
const APP_KEY = process.env.SIM_APP_KEY ?? 'aramnet-sim-key';
const KEY = 'sim-ak-1001-6f1c2d9e4b7a8c3f';
const CHANNEL = 'private-pricing-ext.1.customer_1001.chtok1001a7e2';
const ORIGIN = 'https://dealer.example.ir'; // seed customer 1001's allowed origin
const COIN_ID = 4; // «سکه تمام 86», quantity_based (real catalog 2026-11-28)

let failures = 0;
function check(label, ok, detail = '') {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
}

async function sim(path, body) {
  const res = await fetch(`${BASE}/api/sim/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return res.json();
}

async function api(method, path, { key = KEY, body, headers = {}, origin = ORIGIN } = {}) {
  const res = await fetch(`${BASE}/api/v1/platform/${path}`, {
    method,
    headers: { 'X-SOCKET-KEY': key, ...(origin ? { Origin: origin } : {}), ...headers },
    body,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json, headers: res.headers };
}

function waitFor(ws, predicate, ms = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMessage);
      reject(new Error('timeout waiting for socket frame'));
    }, ms);
    function onMessage(raw) {
      const frame = JSON.parse(raw.toString());
      if (predicate(frame)) {
        clearTimeout(timer);
        ws.off('message', onMessage);
        resolve(frame);
      }
    }
    ws.on('message', onMessage);
  });
}

// Callback listener
const callbacks = [];
const listener = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    callbacks.push(JSON.parse(body));
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
  });
});
await new Promise((r) => listener.listen(0, '127.0.0.1', r));
const callbackUrl = `http://127.0.0.1:${listener.address().port}/v1/aramnet/callback/test-token`;

// Arrange sim state
const reset = await sim('reset');
await sim('settings', { mode: 'AUTO', autoDelaySec: 1, autoDecision: 'APPROVED' });
await sim('customers', { action: 'update', id: 1001, patch: { callbackUrl, callbackTwice: true } });
check('reset + configure', Array.isArray(reset.customers));

// 1. Socket
const ws = new WebSocket(`${BASE.replace(/^http/, 'ws')}/app/${APP_KEY}?protocol=7&client=php&version=1.0&flash=false`);
const established = await waitFor(ws, (f) => f.event === 'pusher:connection_established');
const socketId = JSON.parse(established.data).socket_id;
check('pusher:connection_established', /^\d+\.\d+$/.test(socketId), socketId);

// 2. Auth
const auth = await api('POST', 'pricing-socket/auth', {
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ socket_id: socketId, channel_name: CHANNEL }).toString(),
});
check('auth 200', auth.status === 200 && typeof auth.json.auth === 'string', JSON.stringify(auth.json));
check('auth carries x-ratelimit headers', auth.headers.get('x-ratelimit-limit') === '20' && auth.headers.get('x-ratelimit-remaining') === '19');

const authForm = new URLSearchParams({ socket_id: socketId, channel_name: CHANNEL }).toString();
const formHeaders = { 'Content-Type': 'application/x-www-form-urlencoded' };
const noOrigin = await api('POST', 'pricing-socket/auth', { headers: formHeaders, body: authForm, origin: null });
check('auth without Origin → 403', noOrigin.status === 403, JSON.stringify(noOrigin.json));
const otherOrigin = await api('POST', 'pricing-socket/auth', { headers: formHeaders, body: authForm, origin: 'https://other.example.ir' });
check('auth with another Origin → 403', otherOrigin.status === 403);
const pricesNoOrigin = await api('GET', 'pricing-socket/prices', { origin: null });
check('snapshot without Origin → 200 (check is AUTH_ONLY by default)', pricesNoOrigin.status === 200);

const wrongChannel = await api('POST', 'pricing-socket/auth', {
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ socket_id: socketId, channel_name: 'private-pricing-ext.1.customer_9.x' }).toString(),
});
check('auth other channel → 403', wrongChannel.status === 403);

// 3. Subscribe
ws.send(JSON.stringify({ event: 'pusher:subscribe', data: { channel: CHANNEL, auth: auth.json.auth } }));
const subscribed = await waitFor(ws, (f) => f.event === 'pusher_internal:subscription_succeeded' || f.event === 'pusher:error');
check('subscription_succeeded', subscribed.event === 'pusher_internal:subscription_succeeded' && subscribed.channel === CHANNEL);

// 4. Snapshot (shape of the real service, 2026-11-28)
const snapshot = await api('GET', 'pricing-socket/prices');
const coin = snapshot.json.products?.find((p) => p.product_id === COIN_ID);
check('snapshot', snapshot.status === 200 && coin && coin.buy.p > 0, JSON.stringify(coin));
check('snapshot has the real 9 products', snapshot.json.products?.length === 9);
check(
  'snapshot product currency IRR, no c on sides, buy > sell, r about 60000',
  coin.currency === 'IRR' && !('c' in coin.buy) && coin.buy.p > coin.sell.p && coin.buy.r > 59000,
);

// 5. Ping / pong
ws.send(JSON.stringify({ event: 'pusher:ping', data: {} }));
const pong = await waitFor(ws, (f) => f.event === 'pusher:pong');
check('pusher:ping → pusher:pong', !!pong);

// 6. Tick
const newPrice = coin.buy.p + 1000;
const tickPromise = waitFor(ws, (f) => f.event === 'external.price.changed');
await sim('prices', { productId: COIN_ID, side: 'buy', t: 'u', p: newPrice });
const tickFrame = await tickPromise;
const tick = JSON.parse(tickFrame.data);
check('tick external.price.changed', tick.product_id === COIN_ID && tick.price_type === 'buy' && tick.p === newPrice && tick.v === coin.buy.v + 1 && !('c' in tick), tickFrame.data);

// 6b. A new sell price is followed by a tr tick with the same p, v, e (real feed)
const sellPrice = coin.sell.p + 1000;
const sellTicks = [];
const collectSell = (raw) => {
  const f = JSON.parse(raw.toString());
  if (f.event === 'external.price.changed') sellTicks.push(JSON.parse(f.data));
};
ws.on('message', collectSell);
await sim('prices', { productId: COIN_ID, side: 'sell', t: 'u', p: sellPrice });
await new Promise((r) => setTimeout(r, 300));
ws.off('message', collectSell);
const [uTick, trTick] = sellTicks;
check(
  'sell u then tr echo with the same p, v, e',
  sellTicks.length === 2 && uTick.t === 'u' && trTick.t === 'tr' && trTick.v === uTick.v && trTick.p === uTick.p && trTick.e === uTick.e,
  JSON.stringify(sellTicks),
);

// 7. Orders
const body = (price) => JSON.stringify({ product_id: COIN_ID, type: 'buy', price, trade_measurement_type: 'quantity_based', amount: 1, description: 'TRD-SMOKE-1' });
const json = { 'Content-Type': 'application/json' };

const mismatch = await api('POST', 'orders', { headers: { ...json, 'Idempotency-Key': crypto.randomUUID() }, body: body(newPrice - 1) });
check('wrong price → 409 PRICE_MISMATCH', mismatch.status === 409 && mismatch.json.error === 'PRICE_MISMATCH', JSON.stringify(mismatch.json));

const badKey = await api('POST', 'orders', { headers: { ...json, 'Idempotency-Key': 'not-a-uuid' }, body: body(newPrice) });
check('invalid Idempotency-Key → 422', badKey.status === 422);

const key = crypto.randomUUID();
const first = await api('POST', 'orders', { headers: { ...json, 'Idempotency-Key': key }, body: body(newPrice) });
const second = await api('POST', 'orders', { headers: { ...json, 'Idempotency-Key': key }, body: body(newPrice) });
check('201 {status: true, order_id: string} (vendor page)', first.status === 201 && first.json.status === true && typeof first.json.order_id === 'string', JSON.stringify(first.json));
check('same key → same order_id', second.status === 201 && second.json.order_id === first.json.order_id, JSON.stringify(second.json));

const unknown = await api('GET', `orders/${first.json.order_id}`, { key: 'nope' });
check('unknown key → 401', unknown.status === 401);
const missing = await api('GET', 'orders/999999');
check('other / missing order → 404', missing.status === 404);

// 8. Fault: 429 then same key succeeds
await sim('customers', { action: 'update', id: 1001, patch: { fault: { kind: 'RATE_LIMIT_429', remaining: 1, retryAfterSec: 2 } } });
const key2 = crypto.randomUUID();
const limited = await api('POST', 'orders', { headers: { ...json, 'Idempotency-Key': key2 }, body: body(newPrice) });
check('fault 429 with Retry-After', limited.status === 429 && limited.headers.get('retry-after') === '2');
const retried = await api('POST', 'orders', { headers: { ...json, 'Idempotency-Key': key2 }, body: body(newPrice) });
check('retry same key after 429 → 201', retried.status === 201);

// 9. Callback (AUTO approve after 1 s, sent twice)
await new Promise((r) => setTimeout(r, 4000));
const forFirst = callbacks.filter((c) => c.order_id === first.json.order_id);
check('callback delivered (at least once, here twice)', forFirst.length === 2 && forFirst.every((c) => c.status === 'APPROVED'), JSON.stringify(forFirst));
const status = await api('GET', `orders/${first.json.order_id}`);
check('GET order → APPROVED', status.status === 200 && status.json.status === 'APPROVED', JSON.stringify(status.json));
check(
  'GET order price / amount / total are strings (vendor example)',
  typeof status.json.price === 'string' && status.json.amount === '1' && typeof status.json.total === 'string' && typeof status.json.order_id === 'string',
);

// 10. Rate limit: lower it, the next snapshot past the limit is 429 with Retry-After
await sim('reset');
await sim('settings', { rateLimitPerWindow: 2, rateLimitWindowSec: 60 });
await api('GET', 'pricing-socket/prices');
const lastAllowed = await api('GET', 'pricing-socket/prices');
const overLimit = await api('GET', 'pricing-socket/prices');
check('rate limit: remaining 0 on the last allowed call', lastAllowed.status === 200 && lastAllowed.headers.get('x-ratelimit-remaining') === '0');
check('rate limit: over → 429 + Retry-After', overLimit.status === 429 && Number(overLimit.headers.get('retry-after')) > 0);
await sim('reset');

ws.close();
listener.close();
console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
