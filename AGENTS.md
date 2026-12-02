# arta.aramnet.sim — Aramnet Gold API simulator

**Test tool only.** Not production code. Local by default; since 2026-11-10 also deployed on the **dev cluster** (owner, revising D3) — `arta.infra/skills/aramnet-sim.md`. Never production. Fakes the
Aramnet Gold platform API (`docs/aramnet/README.md` at the workspace root — the only source of
truth for wire shapes) so Arta's Aramnet provider (`arta.backend.api/docs/todo/features/aramnet-integration.md`)
can be built and tested without a real key, a sandbox, or the risk of an IP block.

- Stack: Next.js 16 (App Router) · React 19 · Tailwind v4 · TypeScript strict · `ws` · better-sqlite3. RTL / Vazirmatn.
- **Custom server** `server.ts` (run by `tsx`): Next + fake Pusher v7 WebSocket on **one port, 4200**. Upgrades on `/app/*` → `src/lib/pusher-server.ts`; others → Next (HMR). It also runs the 1 s scheduler (`src/lib/scheduler.ts`: expiry, auto ticker, AUTO decisions, callback queue). The 2026-12-02 price clock uses its own timer (`src/lib/recorded-player.ts`).
- **Shared state on globalThis.** `server.ts` and every Next route bundle load their own copy of `src/lib/*`, so the state (`__aramnetSim`), SQLite handle and the Pusher hub (`__aramnetHub`, port in `src/lib/hub.ts`) live on `globalThis`. Never keep state in module scope.
- **Never import `next/server` from a module `server.ts` loads** (it throws before Next is ready). `NextResponse` lives only in `src/lib/respond.ts` and `src/lib/sim-response.ts`, used by routes.
- Every change is written through to `data/aramnet-sim.sqlite` (gitignored). «بازنشانی کامل» reseeds from `data/seed.json`.
- Keep it simple — no auth hardening. `npm run smoke` (with the sim running) is the regression check.

```mermaid
flowchart LR
  ARTA["arta.backend.api"] -->|"ws /app/{APP_KEY}?protocol=7"| PS["pusher-server.ts"]
  ARTA -->|"/api/v1/platform/*"| ROUTES["Next route handlers"]
  UI["Sim UI"] -->|"/api/sim/*"| ROUTES
  ROUTES --> STATE["globalThis state + SQLite"]
  PS --> STATE
  ROUTES -->|"publish tick via hub"| PS
  SCHED["scheduler (1 s)"] --> STATE
  SCHED -->|"POST {order_id, status}"| ARTA
```

## Run

```bash
npm install
npm run dev        # http://localhost:4200 (http + ws)
npm run smoke      # second shell
```

`npm run typecheck` and `npm run build` must pass. Never use port 5433 (the owner's port-forward).

## Layout

| Path | Purpose |
|------|---------|
| `server.ts` | Custom server: Next handler + Pusher upgrade + scheduler |
| `data/seed.json` | Catalog of 2026-11-28; prices are the first both-sided Rial quote of 2026-12-02. Customer 1001 has a fixed key / channel token / allowed origin. Copied from the image on every container start (`docker-entrypoint.sh`) |
| `data/recorded-session.json` | Timing of the 2026-12-02 production prices (no rial path). Rebuilt with `scripts/build-recorded-session.mjs`. Copied next to the seed on container start |
| `src/app/api/v1/platform/*` | Aramnet wire endpoints: `pricing-socket/auth`, `pricing-socket/prices`, `orders`, `orders/[id]` |
| `src/app/api/sim/*` | Control API for the UI: `state`, `settings`, `customers`, `products`, `prices`, `orders`, `reset` |
| `src/lib/wire.ts` | Identity (`X-SOCKET-KEY`, IP block, disabled key, `Origin`, per-key rate limit on auth + snapshot) + answer shapes |
| `src/lib/orders.ts` | `POST /orders` decision (faults, idempotency, validation, 409), status changes, AUTO |
| `src/lib/callbacks.ts` | Callback queue: twice, retries, optional HMAC (sim-invented) |
| `src/lib/price-walk.ts` | ±percent walk; wire buy stays above wire sell so Arta does not skip the quote |
| `src/lib/recorded-quote.ts` | One recorded event: random ±step, shared by the two sides for 500 ms |
| `src/lib/recorded-player.ts` | Plays `recorded-session.json` on its own timer. `npm test` checks the quote and the file |
| `src/lib/prices.ts` | Snapshot, tick payload, side changes (`u tr e ec m cc`), expiry, random walk |
| `src/lib/pusher-server.ts` / `pusher-auth.ts` | Fake Pusher v7 / channel HMAC |
| `src/components/*` | UI panels; `VendorQuestionsPanel` = the open-question settings |
| `scripts/smoke.mjs` | End-to-end check against a running sim |

## Rules

- **Match `docs/aramnet/README.md` exactly.** Arta's client is written against the same page. When the vendor page and the sim disagree, fix the sim and its docs.
- **Open vendor questions stay settings** (`VendorAssumptions` in `src/lib/types.ts`). Never hard-code one answer; default to the best reading of the vendor page and list it in `README.md` § Open vendor questions. When Aramnet answers, change the default and note the answer.
- Anything the vendor page does not define (error bodies, `X-Aramnet-Signature`, the `201` `status` value) is marked **sim-invented** in the README.
- Persian UI, verb-first short buttons, Persian digits for numbers (`src/lib/format.ts`), technical strings (keys, ids, URLs, channel) Western in `dir="ltr"`.
- No delete in the UI: customers are switched off, products hidden. Orders stay as history.
- Docs in the same turn as code: `README.md`, `docs/flows/*` (Mermaid required — root `AGENTS.md` § Mermaid Diagrams).

See [`docs/README.md`](./docs/README.md) for flows.
