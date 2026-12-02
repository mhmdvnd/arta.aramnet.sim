# Price socket flow

Fake Pusher v7 on `ws://localhost:4200/app/{APP_KEY}?protocol=7`. Code: `src/lib/pusher-server.ts`, `src/lib/prices.ts`.

```mermaid
sequenceDiagram
  participant A as Arta backend
  participant WS as Sim Pusher
  participant H as Sim HTTP
  actor Op as Operator (UI / ticker)
  A->>WS: upgrade /app/{APP_KEY}?protocol=7
  WS-->>A: pusher:connection_established {socket_id, activity_timeout}
  A->>H: POST pricing-socket/auth (X-SOCKET-KEY, Origin, socket_id, channel_name)
  H-->>A: {auth: "APP_KEY:hmac(socket_id:channel)"} + x-ratelimit-limit / -remaining
  A->>WS: pusher:subscribe {channel, auth}
  WS-->>A: pusher_internal:subscription_succeeded
  A->>H: GET pricing-socket/prices
  H-->>A: {products: [{product_id, buy, sell, product_name, currency}]}
  Op->>H: change a side (u / tr / e / ec / m / cc)
  H->>WS: hub.publish (v + 1)
  WS-->>A: external.price.changed {product_id, price_type, p, v, e, r, t, c?, lp?, le?}
  opt new sell price and «تیک tr پس از هر قیمت تازه sell» on
    WS-->>A: external.price.changed same p, v, e with t = tr
  end
  WS-->>A: pusher:ping (after activity_timeout of silence)
  A->>WS: pusher:pong
```

Connection checks:

```mermaid
flowchart TD
  UP["WebSocket upgrade on /app/*"] --> BLK{"IP blocked?"}
  BLK -->|yes| H403["HTTP 403, no socket"]
  BLK -->|no| APPK{"app key matches?"}
  APPK -->|no| E4001["pusher:error 4001 + close"]
  APPK -->|yes| PROTO{"protocol >= 5?"}
  PROTO -->|no| E4007["pusher:error 4007 + close"]
  PROTO -->|yes| EST["connection_established"]
  EST --> SUB{"pusher:subscribe: private channel<br/>with a valid signature?"}
  SUB -->|no| ERR["pusher:error, not subscribed"]
  SUB -->|yes| OK["subscription_succeeded, ticks flow"]
  OK --> PING{"pong within 30 s of a server ping?"}
  PING -->|yes| OK
  PING -->|no| CLOSE["close 4201"]
```

HTTP checks for auth and snapshot (code: `resolveIdentity` in `src/lib/wire.ts`):

```mermaid
flowchart TD
  REQ["POST auth / GET prices"] --> IPB{"«مسدود کردن IP» on?"}
  IPB -->|yes| F403["403"]
  IPB -->|no| KEY{"X-SOCKET-KEY known?"}
  KEY -->|no| F401["401"]
  KEY -->|yes| ACT{"key active?"}
  ACT -->|no| F403K["403"]
  ACT -->|yes| ORGQ{"Origin checked for this call?<br/>(auth: AUTH_ONLY or ALL_CALLS; prices: ALL_CALLS;<br/>never when the allowed origin is empty)"}
  ORGQ -->|no| RATE
  ORGQ -->|yes| ORG{"Origin equals the allowed origin?"}
  ORG -->|no| F403O["403 origin not allowed"]
  ORG -->|yes| RATE{"limit on and the key's window used up?"}
  RATE -->|yes| F429["429 + Retry-After"]
  RATE -->|no| OKH["answer + x-ratelimit-limit / -remaining"]
```

Ticks go to the channel of **every active customer** (the sim has no price groups). A tick's `r` is seconds left at publish (default lifetime 60 000 s, as on the real feed); `e` / `r` are `null` without a TTL. `c` is on a tick only when the feed currency is not IRR; the snapshot always carries the product-level `currency`. A live side whose `e` passes is expired by the scheduler with `t = e`.

The 1 s scheduler still expires sides and decides orders. «تغییر خودکار قیمت» picks a walk with «روش تغییر».

«گام درصدی» is `randomWalkTick` in `src/lib/prices.ts` and `walkQuote` in `src/lib/price-walk.ts`: one interval, every active product, ±step percent. «زمان‌بندی ۲ دسامبر» is `src/lib/recorded-player.ts`. It plays `data/recorded-session.json` (built by `scripts/build-recorded-session.mjs` from the 2026-12-02 production prices): each row is one event with the real gap before it, on its own timer, then the day starts again after 1 s. The rial path is not copied. A changed side moves ± that product's median step. The two sides share the step when they move within 500 ms. Wire `buy` stays above wire `sell`. A side the recording closed is published as `cc`. Products 7, 8 and 9 are closed at the first instant of each loop.

```mermaid
flowchart TD
  PASS["Scheduler pass, 1 s"] --> ON{"Ticker on?"}
  ON -->|no| SKIP["No price walk"]
  ON -->|yes| KIND{"Recorded timing?"}
  KIND -->|no| INT{"Percent interval elapsed?"}
  INT -->|no| SKIP
  INT -->|yes| DRAW["One random percent in ±step on every live side"]
  DRAW --> SPREAD{"Rounded buy <= sell, and both live?"}
  SPREAD -->|yes| BUMP["Set buy to sell + 1"]
  SPREAD -->|no| KEEP["Keep the rounded prices"]
  BUMP --> ANY{"Any live side changed?"}
  KEEP --> ANY
  ANY -->|no| SKIP
  ANY -->|yes| PUB["Save, then publish u ticks — order that keeps buy above sell"]
  KIND -->|yes| ARM{"Player already waiting for the next gap?"}
  ARM -->|yes| SKIP
  ARM -->|no| START["Start the recorded player"]
```

```mermaid
flowchart TD
  EV["Due recorded event"] --> OPEN{"Side open in the recording?"}
  OPEN -->|no, and it is live now| CC["Publish cc and keep the last price"]
  OPEN -->|yes| MOVED{"That side's price changed?"}
  MOVED -->|no| HOLD["Keep the current price"]
  MOVED -->|yes| PAIR{"Same product stepped within 500 ms?"}
  PAIR -->|yes| REUSE["Reuse that step"]
  PAIR -->|no| SIGN["Draw plus or minus the product step"]
  REUSE --> CROSS{"Both sides open and buy <= sell?"}
  SIGN --> CROSS
  CROSS -->|yes| FIX["Set buy to sell plus the recorded spread"]
  CROSS -->|no| PUB["Publish u for each side that changed"]
  FIX --> PUB
  HOLD --> MORE{"Another event due now?"}
  CC --> MORE
  PUB --> MORE
  MORE -->|yes| EV
  MORE -->|no| DAY{"End of the day?"}
  DAY -->|yes| LOOP["Wait 1 s, then the first event again"]
  DAY -->|no| SLEEP["Wait the next recorded gap"]
  LOOP --> EV
  SLEEP --> EV
```
