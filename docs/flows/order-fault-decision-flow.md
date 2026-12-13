# `POST /orders` fault decision flow

The exact order of checks for one order call. Code: `resolveIdentity` in `src/lib/wire.ts`, `placeOrder` in `src/lib/orders.ts`.

```mermaid
flowchart TD
  IN["POST /api/v1/platform/orders"] --> IP{"«مسدود کردن IP» on?"}
  IP -->|yes| R403IP["403"]
  IP -->|no| KEY{"X-SOCKET-KEY known?"}
  KEY -->|no| R401["401"]
  KEY -->|yes| ACT{"key active?"}
  ACT -->|no| R403K["403"]
  ACT -->|yes| ORG{"«بررسی Origin» = همه درخواست‌ها,<br/>allowed origin set and Origin differs?"}
  ORG -->|yes| R403G["403 origin not allowed"]
  ORG -->|no| ORD{"order access on?"}
  ORD -->|no| R403O["403 (price-only key)"]
  ORD -->|yes| FAULT{"armed fault with calls left?<br/>(takes one)"}
  FAULT -->|"429"| R429["429 + Retry-After, no order"]
  FAULT -->|"503"| R503["503, no order"]
  FAULT -->|"422"| R422F["422, no order"]
  FAULT -->|"timeout before create"| HANG1["hold hangSec, then 504, no order"]
  FAULT -->|"409"| R409F["409 PRICE_MISMATCH (expected = live p)"]
  FAULT -->|"none or timeout after create"| UUID{"Idempotency-Key absent or valid UUID?"}
  UUID -->|no| R422U["422"]
  UUID -->|yes| REPLAY{"same key for this customer<br/>within the window, and replay = original?"}
  REPLAY -->|yes| ORIG["original 201 {status: true, order_id}"]
  REPLAY -->|no| VALID{"body valid?<br/>(fields, value_based setting, no customer_id,<br/>product visible, measurement type,<br/>weight amount on the product order step if one is set)"}
  VALID -->|no| R422V["422 {message, errors}"]
  VALID -->|yes| OPEN{"live p of the matching side > 0?<br/>(side mapping setting)"}
  OPEN -->|no| R422C["422 side not tradable"]
  OPEN -->|yes| PRICE{"price equals live p?"}
  PRICE -->|no| R409["409 PRICE_MISMATCH"]
  PRICE -->|yes| CREATE["create order, 201 {status, order_id}"]
  ORIG --> TA{"fault was timeout after create?"}
  R422U --> TA
  R422V --> TA
  R422C --> TA
  R409 --> TA
  CREATE --> TA
  TA -->|yes| HANG2["hold hangSec, then 504 (order exists if created)"]
  TA -->|no| SEND["send the answer"]
```

Notes:
- A fault is consumed by every order call that passes the access checks, including same-key retries. With `429 × 1`, the first call gets `429` and the retry with the same key creates the order (D11).
- With «تکرار Idempotency-Key در پنجره» = سفارش تازه, the replay branch is skipped and every call creates a new order.
- After the window (default 300 s) the same key creates a **second** order — the reason Arta stops replaying at 240 s.
