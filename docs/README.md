# arta.aramnet.sim docs

| Task | Doc |
|------|-----|
| Order placed → decided → callback (AUTO / MANUAL, twice, retries) | [`flows/order-callback-flow.md`](./flows/order-callback-flow.md) |
| How one `POST /orders` call is answered (faults, idempotency, 409) | [`flows/order-fault-decision-flow.md`](./flows/order-fault-decision-flow.md) |
| Socket connect, auth, subscribe, ticks, ping | [`flows/price-socket-flow.md`](./flows/price-socket-flow.md) |
| Setup, values to paste into Arta, open vendor questions | [`../README.md`](../README.md) |
| Agent rules, layout | [`../AGENTS.md`](../AGENTS.md) |
| Real Aramnet contract | [`docs/aramnet/README.md`](../../docs/aramnet/README.md) |
| Arta integration spec | [`aramnet-integration.md`](../../arta.backend.api/docs/todo/features/aramnet-integration.md) |

```mermaid
flowchart LR
  UI["Sim UI (browser)"] -->|"/api/sim/*"| SIM["arta.aramnet.sim :4200"]
  ARTA["arta.backend.api"] -->|"HTTP /api/v1/platform/* + ws /app/*"| SIM
  SIM -->|"POST callback {order_id, status}"| ARTA
```
