# Aramnet Simulator (`arta.aramnet.sim`)

A local stand-in for **Aramnet Gold** (آرام گلد), the second external provider Arta connects a dealer's galleries to (owner decision **D3**). It lets you build and test Arta's Aramnet integration end to end without a real Aramnet account, without a sandbox, and without any risk of getting the egress IP blocked.

> **Test tool only.** Never in production. Since 2026-11-10 it also runs on the **development cluster** (owner) — `https://aramnet-dev.palangesorati.site`, UI behind gateway basic auth, API + socket in-cluster only; see `arta.infra/skills/aramnet-sim.md`. The only source of truth for wire shapes is [`docs/aramnet/README.md`](../docs/aramnet/README.md); how Arta uses it is in [`arta.backend.api/docs/todo/features/aramnet-integration.md`](../arta.backend.api/docs/todo/features/aramnet-integration.md).

The simulator:

- serves Aramnet's HTTP API under `/api/v1/platform/...` (channel auth, price snapshot, place order, order status);
- runs a **Pusher v7-compatible WebSocket** on the same port, with private-channel auth, ping / pong and `external.price.changed` ticks;
- has customers (one access key per gallery), products with buy / sell prices, close / expire / TTL;
- approves or rejects orders **automatically** after N seconds or **manually** from the UI, then POSTs the callback `{order_id, status}`;
- simulates faults per customer: `409`, `429` + `Retry-After`, `503`, `422`, timeout before / after create, disabled key, IP block;
- turns each **open vendor question** into a visible setting instead of guessing one answer;
- matches what the **real Aramnet** showed on 2026-11-28 (read-only probe from production): the real 9-product catalog in Rial, product-level `currency`, the `Origin` rule, `x-ratelimit-*` headers, `r` ≈ 60 000 s and the `tr` tick that repeats a new sell price.

## Quick start

```bash
cd arta.aramnet.sim
npm install
npm run dev          # http + ws on http://localhost:4200
npm run smoke        # in a second shell: full check against the running sim (resets it first)
```

`npm run build` + `npm run start` runs the same custom server in production mode. Port: `PORT` env (default **4200**; `arta.zaryar.sim` uses 4100).

Why a custom server: Next.js route handlers cannot host a WebSocket. `server.ts` (run with `tsx`) serves Next and the fake Pusher on **one port**. Upgrades on `/app/*` go to Pusher; all other upgrades (dev HMR) go to Next. `next dev` alone works for the UI and HTTP API but has no socket and no scheduler.

## Connecting Arta

The «اتصال به آرتا» and «مشتری‌ها» panels show every value with a copy button. With the default seed:

| Arta pair setting | Value |
|---|---|
| `goldDomain` | `http://localhost:4200` |
| `origin` | `https://dealer.example.ir` — the seed customer's «دامنه مجاز». Arta requires it (2026-11-28) and sends it as `Origin`; the sim answers `403` on auth when it differs (see «بررسی Origin») |
| `pusherHost` | `localhost` |
| `pusherPort` | `4200` |
| `pusherAppKey` | `aramnet-sim-key` |
| scheme | **`ws://` (no TLS)** — the real service is `wss://…:443`. Arta's client must allow plain `ws` for this host (e.g. derive it from the port or a dev-only flag). |
| `accessKey` (secret) | `sim-ak-1001-6f1c2d9e4b7a8c3f` (seed customer 1001, «گالری نمونه») |
| `channel` (secret) | `private-pricing-ext.1.customer_1001.chtok1001a7e2` |
| `priceUnit` | **`RIAL`** (answered 2026-11-28: the real snapshot says `currency: "IRR"`) |

Socket URL: `ws://localhost:4200/app/aramnet-sim-key?protocol=7&client=php&version=1.0&flash=false`.
`APP_ID` is `1`. The app secret (`aramnet-sim-secret`) stays inside the sim, the same as on the real service. Change the identity with `ARAMNET_SIM_APP_ID` / `ARAMNET_SIM_APP_KEY` / `ARAMNET_SIM_APP_SECRET`.

Then, in the customer card, set the **callback URL** to Arta's route:

```
http://localhost:<backend-port>/v1/aramnet/callback/<token>
```

Each new customer («افزودن مشتری») gets a random access key, channel token and customer id, and an optional allowed origin. «تعویض کلید» rotates key + channel token (key-rotation testing).

### On the development cluster

Arta's API reaches the sim **in-cluster**, not through the public UI host. Pair values: `goldDomain` `http://arta-aramnet-sim.arta.svc.cluster.local:4200`, `pusherHost` `arta-aramnet-sim.arta.svc.cluster.local`, `pusherPort` `4200`, `pusherTls` `false`, plus the same app key, key, channel, `origin` and `RIAL`. Callback URL in the customer card: `http://arta-api.arta.svc.cluster.local:3000/v1/aramnet/callback/<token>`. Deploy and verify: `arta.infra/skills/aramnet-sim.md`.

The image's `seed.json` and `recorded-session.json` are copied onto the volume on **every start** (`docker-entrypoint.sh`); the live state (`aramnet-sim.sqlite`) is kept. After deploying a build with a new catalog, press «بازنشانی کامل» once to load it.

### CI/CD (development only)

Repo `github.com/mhmdvnd/arta.aramnet.sim`. Every push to `main` runs `.github/workflows/build-aramnet-sim-dev.yml`: image `dev-<sha8>` → Docker Hub → copied to the Kubit dev bucket `vanda-dev-docker-bucket.r1.kubit.dev` → `deploy(development)` commit on `arta.infra` `develop` → ArgoCD `dev-arta-aramnet-sim`. The bucket copy is required: Docker Hub answers **403** to the dev cluster (2026-12-02). There is no production workflow and never will be. `./build-and-push.sh <tag>` builds and pushes to Docker Hub by hand.

GitHub environment `development`: secrets `DOCKER_USERNAME`, `DOCKER_HUB_TOKEN`, `KUBIT_REGISTRY_PASSWORD` (dev bucket, full access), `K8S_REPO_TOKEN` (push to `arta.infra`); variable `KUBIT_REGISTRY_USERNAME` — same values as `arta.admin.dash`'s development environment.

```mermaid
flowchart LR
  P["push to main"] --> B["build dev-sha8<br/>Docker Hub"]
  B --> K{"Kubit dev bucket copy OK?"}
  K -->|no| F["job fails, overlay untouched"]
  K -->|yes| I["arta.infra develop: overlay newName + newTag"]
  I --> A["ArgoCD dev-arta-aramnet-sim pulls from the bucket"]
```

The deployment uses `Recreate` (SQLite volume): the old pod stops before the new one pulls, so an image that cannot be pulled means the sim is down until a pullable tag is deployed.

```mermaid
sequenceDiagram
  participant A as Arta backend
  participant WS as Sim Pusher (ws :4200)
  participant H as Sim HTTP (:4200)
  A->>WS: connect /app/aramnet-sim-key?protocol=7
  WS-->>A: pusher:connection_established (socket_id)
  A->>H: POST /api/v1/platform/pricing-socket/auth (X-SOCKET-KEY, socket_id, channel_name)
  H-->>A: { auth }
  A->>WS: pusher:subscribe { channel, auth }
  WS-->>A: pusher_internal:subscription_succeeded
  A->>H: GET /api/v1/platform/pricing-socket/prices
  H-->>A: { products: [...] }
  WS-->>A: external.price.changed (ticks)
  WS-->>A: pusher:ping
  A->>WS: pusher:pong
```

## Features

### Customers and keys

| Control | Effect |
|---|---|
| «کلید فعال» off | every call with that key → `403`; the key still exists |
| «دسترسی سفارش» off | price-only key: auth / snapshot work, `POST /orders` → `403` |
| «callback دوبار» on | every final callback is sent twice (1 s apart) — at-least-once testing |
| «مسدود کردن IP» (settings) | **global**: every API call → `403`, socket upgrades → HTTP `403`, open sockets closed (`4009`) |
| unknown / missing `X-SOCKET-KEY` | `401` |
| «دامنه مجاز (Origin)» + «بررسی Origin» (settings) | `Origin` missing or not the customer's allowed origin → `403`. **Default: auth only** (Aramnet's note names the auth request); «همه درخواست‌ها» checks every call; empty allowed origin or «خاموش» = no check |
| «سقف درخواست Auth و قیمت هر کلید» (settings) | auth + snapshot carry `x-ratelimit-limit` / `x-ratelimit-remaining` (real: limit 20). Over the limit in the window → `429` + `Retry-After`. The window (default 60 s) is **sim-invented**; «بازنشانی کامل» clears the counters |

There is no delete. A customer is switched off, a product is hidden.

### Products and prices

Seed: [`data/seed.json`](./data/seed.json) — the **real Aramnet catalog** of 2026-11-28 (ids, names, measurement) with the first both-sided **Rial** quote of production 2026-12-02. Wire buy is the higher number. Products: 1 «نقد فردا», 2 «نقد پس فردا», 4–6 «سکه 86» (تمام / نیم / ربع), 7–9 «تاریخ پایین», 14 «گرم 18 نقد فردا». Coins are `quantity_based`, 14 is `weight_based` (gram). 1, 2 and 14 are future trading and are never mapped in Arta (owner); 1 and 2 are `weight_based` here but their unit is not confirmed. A side's default lifetime is **60 000 s** (`r` on the real feed). Per side (`buy`, `sell`) the UI shows `p`, `v`, `t`, `e` and can send any `t`:

| `t` | Effect |
|---|---|
| `u` | new price (`p` > 0); `e` = now + «عمر قیمت» if set |
| `tr` | TTL extended (live side only; bumps `v`) |
| `e` / `ec` | expired (`p = 0`), `lp` / `le` = last live price / expiry |
| `m` / `cc` | closed (`p = -1`), `lp` / `le` set |

Every change bumps `v` for that (product, side) and pushes a tick to every active customer's channel. With «تیک tr پس از هر قیمت تازه sell» (on by default) a new **sell** price (`u`, by hand or by the walk) is followed by a second tick with `t = tr` and the **same** `p`, `v` and `e`, as the real feed does; the stored side keeps `t = u`. Arta must drop it as an old version. A live side whose `e` passes is expired automatically (`t = e`). «تغییر خودکار قیمت» is off by default. «روش تغییر» picks the walk. «گام درصدی» walks **every active product** each interval: one random percent in ±«گام» on both live sides, then a `u` tick for each side that changed. A closed or expired side (`p <= 0`) stays closed. «زمان‌بندی ۲ دسامبر» (the default method) plays [`data/recorded-session.json`](./data/recorded-session.json): the gaps between the 7,831 production rows of 2026-12-02, then the day starts again. The amounts are not copied. Each changed side moves by ± that product's usual step, and the two sides share one step when they move within 500 ms. Products 7, 8 and 9 close at the start of each loop. After rounding, wire **buy stays strictly above wire sell** (buy is the dealer's sell price). Arta stores the sides swapped and skips a quote whose buy column is above its sell column, so the opposite order never reaches the platform. The first tick of a pair is the one that still leaves buy above sell. A fresh install's percent walk uses **60 seconds** and **1 %**. A snapshot that already stored the old 3-second / 0.1 % values keeps those until you change the fields. The decision charts are in [`docs/flows/price-socket-flow.md`](./docs/flows/price-socket-flow.md). «بازنشانی کامل» loads the 2026-12-02 starting prices. Hidden products leave the snapshot and reject orders (`422`).

### Orders

- **AUTO:** the order is `PROCESSING`, then after N seconds becomes the chosen final status (`APPROVED` / `REJECTED` / `EXPIRED`).
- **MANUAL:** «تایید» / «رد» / «منقضی کردن» in the order list. «ثبت وضعیت» sets **any** status text (for the unknown-status branch) and sends its callback. «ارسال دوباره callback» re-sends the current status.
- A final status queues the callback `{order_id, status}` (`Content-Type: application/json`). A failed delivery (network or non-2xx) is retried every 5 s up to «تکرار callback». Every attempt is listed under the order.
- `201` body is the vendor page's `{"status": true, "order_id": "50001"}` (`order_id` a string). `Idempotency-Key` within the window (default **300 s**) returns the same body for the original order; after the window it creates a new order (the real risk the backend's 240 s rule avoids).
- The order list shows idempotency key, description, raw body, status history and callback attempts. «گزارش درخواست‌ها» lists the last 100 API calls with status and reason.

### Fault simulation (per customer, next N order calls)

| Fault | Answer |
|---|---|
| `409 PRICE_MISMATCH` | `{error: "PRICE_MISMATCH", expected_price, submitted_price}`. Also automatic whenever `price` ≠ the live `p` of the matching side |
| `429` | `{message}` + `Retry-After` header (seconds, configurable) — no order created |
| `503` | order engine not ready — no order created |
| `422` | business-rule failure — no order created |
| timeout before create | holds the request «مکث خطای timeout» seconds, then `504`; no order |
| timeout after create | processes the call normally (creates the order, or answers a replay), then holds and answers `504`; a same-key retry returns the original `201` |

Decision order for `POST /orders` is in [`docs/flows/order-fault-decision-flow.md`](./docs/flows/order-fault-decision-flow.md).

## API reference

| Method | Path | Notes |
|---|---|---|
| POST | `/api/v1/platform/pricing-socket/auth` | form (or JSON) `socket_id`, `channel_name` → `{auth: "APP_KEY:hmac"}` + `x-ratelimit-*`; other channel → `403`; bad fields → `422`; wrong / missing `Origin` → `403` |
| GET | `/api/v1/platform/pricing-socket/prices` | `{products: [{product_id, buy: {p,v,e,r,t}, sell: {...}, product_name, currency}]}` + `x-ratelimit-*` (real shape, 2026-11-28) |
| POST | `/api/v1/platform/orders` | `{product_id, type, price, trade_measurement_type, amount \| total, description?}` → `201 {status: true, order_id}`; `customer_id` / `created_by` → `422` |
| GET | `/api/v1/platform/orders/{id}` | `{order_id, product_id, type, price, amount, total, status, created_at}` — `order_id`, `price`, `amount`, `total` are **strings** (vendor example); another key's order → `404` |

Every call needs `X-SOCKET-KEY` (and `Origin` per «بررسی Origin»). Error bodies use Laravel's shapes (`{message}`, `{message, errors}`) — **the vendor page documents status codes only**, so Arta must branch on the code. `e` and `r` are `null` when a side has no expiry. The snapshot always has the product-level `currency` (setting, default `IRR`); a tick carries `c` only when that currency is not IRR (vendor page).

Pusher frames: `data` is a JSON **string** (as on real Pusher); `pusher:error` carries an object. Bad app key → `pusher:error` `4001` + close; missing / old protocol → `4007`; bad private-channel signature → `pusher:error` (no subscription). The server sends `pusher:ping` after «فاصله pusher:ping» seconds of silence and closes with `4201` if no `pusher:pong` arrives within 30 s; a client `pusher:ping` gets `pusher:pong`.

**Order step (local test only, Arta open-items plan B7).** A weight item can carry an «گام سفارش» in the products panel (in the item's own unit; empty = no check). A `weight_based` order whose `amount` is not a whole multiple of it is answered `422 {errors: {amount}}` and no order is created. It is a sim-invented control: the vendor page names no step, and the real step is an open vendor question (Arta open-items plan Q11).

Control routes used by the UI (`/api/sim/*`): `state`, `settings`, `customers`, `products`, `prices`, `orders`, `reset`.

## Open vendor questions

Integration spec § Open Questions. Questions 1, 7 and 8 were settled by Aramnet's note and the real feed on 2026-11-28; 2 and 6 partly. The rest stay settings in «فرض‌ها برای پرسش‌های بی‌پاسخ آرام‌نت», defaulting to the best reading of the vendor page.

| # | Question | Sim setting | Default |
|---|---|---|---|
| 1 | Is `p` Rial? per gram / per piece? | «واحد قیمت p», «ارز» | **Answered: Rial** (`currency: "IRR"` on every product); unit per item from its name |
| 2 | Which snapshot side is the price of order `type=buy`? | «قیمت سفارش type=buy با کدام سمت» | same name (`buy` ↔ `buy`); **the real feed agrees** (`buy` > `sell` everywhere), not confirmed in writing |
| 3 | Is the callback signed? retry schedule? URL per key or per app? | «امضای callback» (optional HMAC-SHA256 of the body in `X-Aramnet-Signature` — **sim-invented**), «تکرار callback»; URL is per customer | no signature, 3 retries every 5 s |
| 4 | Lookup by `Idempotency-Key` / `description`? | none — the sim, like the vendor page, has no such endpoint | — |
| 5 | Full status list? how long `PROCESSING`? | «وضعیت سفارش تازه», «ثبت وضعیت» (any text), MANUAL mode (unbounded wait) | `PROCESSING` → `APPROVED` / `REJECTED` / `EXPIRED` |
| 6 | Rate limits, ping interval? | «فاصله pusher:ping», «سقف درخواست Auth و قیمت هر کلید», the `429` fault | **Seen:** `activity_timeout` 30, `x-ratelimit-limit: 20` on auth + snapshot (window unknown) |
| 7 | Sandbox / whitelist? | this sim; «مسدود کردن IP»; «بررسی Origin» | **Answered:** no sandbox; only `195.96.128.156` with the allowed `Origin`, else `403` |
| 8 | `value_based` needed? | «سفارش value_based» | **Not needed** (gram and piece items); rejected with `422` |
| 9 | Same key within 300 s → the original `201`? | «تکرار Idempotency-Key در پنجره», «پنجره Idempotency» | original `201`, 300 s |
| 10 | Does `description` come back? | «description در GET و callback برگردد» | no |

The `201` body follows the vendor page literally: `{"status": true, "order_id": "…"}` (until 2026-11-28 the sim sent the order's status there, a guess). The new order's status (`PROCESSING` by default, question 5) is visible through `GET`.

## Persistence

```mermaid
flowchart TD
  START["Process start"] --> MEM{"globalThis state exists?"}
  MEM -->|yes| USE["Use memory"]
  MEM -->|no| ROW{"SQLite row exists?"}
  ROW -->|yes| LOAD["Hydrate memory from snapshot"]
  ROW -->|no| SEED["Seed from data/seed.json and save"]
  CHANGE["Any change (settings, customer, price, order, log)"] --> SAVE["Write snapshot to data/aramnet-sim.sqlite"]
  RESET["«بازنشانی کامل»"] --> FRESH["Replace memory with seed and save"]
```

Orders are kept as history (never removed except by «بازنشانی کامل»). Open sockets are live-only and never saved.

More: [`docs/`](./docs/README.md) for flows, [`AGENTS.md`](./AGENTS.md) for agent rules.
