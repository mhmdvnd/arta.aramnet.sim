# Order and callback flow

How an order lives in the sim, from `POST /orders` to the final-status callback. Code: `src/lib/orders.ts`, `src/lib/callbacks.ts`, `src/lib/scheduler.ts`.

```mermaid
sequenceDiagram
  participant A as Arta backend
  participant H as Sim HTTP
  participant S as Sim scheduler (1 s)
  actor Op as Operator (UI)
  A->>H: POST /api/v1/platform/orders (X-SOCKET-KEY, Idempotency-Key, price = raw p)
  H-->>A: 201 {status: PROCESSING, order_id}
  opt same Idempotency-Key within the window
    A->>H: POST /orders again (timeout retry)
    H-->>A: 201 original {status, order_id}
  end
  alt mode AUTO
    S->>S: decideAt passed → status = chosen decision
  else mode MANUAL
    Op->>H: «تایید» / «رد» / «منقضی کردن» / «ثبت وضعیت»
  end
  H->>A: POST callbackUrl {order_id, status}
  opt «callback دوبار» on
    H->>A: same callback again (1 s later)
  end
  A->>H: GET /api/v1/platform/orders/{order_id}
  H-->>A: {order_id, product_id, type, price, amount, total, status, created_at}
```

Callback delivery and retry:

```mermaid
flowchart TD
  F["final status set (AUTO or UI)"] --> Q["queue callback (and a 2nd copy if «callback دوبار»)"]
  Q --> URL{"customer has a callback URL?"}
  URL -->|no| LOG["record 'no callback URL', stop"]
  URL -->|yes| SIGN{"«امضای callback» = HMAC?"}
  SIGN -->|yes| HDR["add X-Aramnet-Signature (sim-invented)"]
  SIGN -->|no| POST["POST {order_id, status}"]
  HDR --> POST
  POST --> OK{"2xx?"}
  OK -->|yes| DONE["record attempt, done"]
  OK -->|"no / network error"| LEFT{"retries left?"}
  LEFT -->|yes| WAIT["re-queue in 5 s"]
  WAIT --> POST
  LEFT -->|no| GIVEUP["record attempt, stop"]
```

Order status in the sim:

```mermaid
stateDiagram-v2
  [*] --> PROCESSING: 201 (initial status setting)
  PROCESSING --> APPROVED: AUTO or «تایید»
  PROCESSING --> REJECTED: AUTO or «رد»
  PROCESSING --> EXPIRED: AUTO or «منقضی کردن»
  PROCESSING --> CUSTOM: «ثبت وضعیت» (any text)
  CUSTOM --> APPROVED: «تایید»
  CUSTOM --> REJECTED: «رد»
  APPROVED --> CUSTOM: «ثبت وضعیت» (testing only)
  REJECTED --> CUSTOM: «ثبت وضعیت» (testing only)
  EXPIRED --> CUSTOM: «ثبت وضعیت» (testing only)
```

A final status cannot be replaced by another final status from the approve / reject / expire buttons; «ثبت وضعیت» is free-form on purpose so Arta's "unknown status" and "status changed after final" paths can be tested.
