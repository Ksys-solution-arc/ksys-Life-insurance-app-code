# Payment Service – Go 1.22 · standard library

Collects premiums and issues refunds. No third-party dependencies.

## Run

```bash
go run .          # http://localhost:8084
go test ./...
```

## Storage

Data is stored in PostgreSQL database `payment_db` when `DATABASE_URL` (e.g. `postgres://payment_svc:…@localhost:5432/payment_db?sslmode=disable`) is set; Docker Compose sets it. Without it, payments are kept in memory. The idempotency key has a unique index, so a retried request can never create a second payment, even across restarts. The Docker build runs `go mod tidy` to fetch the pgx driver.

## Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/health` | Health check |
| POST | `/api/payments` | Charge a premium (send an `Idempotency-Key` header) |
| GET | `/api/payments?policyId=POL-…` | List payments, optionally by policy |
| GET | `/api/payments/{id}` | Get one payment |
| POST | `/api/payments/{id}/refund` | Refund a successful payment |

Methods: `UPI`, `CARD`, `NETBANKING`, `NACH`. Statuses: `PENDING → SUCCESS | FAILED`, `SUCCESS → REFUNDED`.

## Money and safety rules

- **Amounts are integers in paise** (`125000` = ₹1,250.00). No floating point for money.
- **Idempotency:** a repeated request with the same `Idempotency-Key` returns the original payment
  with `200` instead of charging again.
- The gateway sits behind the `Gateway` interface. `SimulatedGateway` approves everything except
  amounts ending in 13 paise, which it declines, so the failure path can be tested.

## Example

```bash
curl -X POST localhost:8084/api/payments \
  -H 'Content-Type: application/json' -H 'Idempotency-Key: 7f3c-001' \
  -d '{"policyId":"POL-500001","customerId":"CUS-100001","amountPaise":125000,"method":"UPI"}'
```

## Code layout

```
main.go                       Server bootstrap and timeouts
internal/payment/model.go     Types and validation
internal/payment/store.go     Concurrency-safe in-memory store
internal/payment/gateway.go   Provider interface and simulator
internal/payment/handler.go   HTTP routes (Go 1.22 method+path patterns)
```

## Go conventions for this service

- Standard library only; `internal/` keeps packages private to the service.
- Mutations go through `Store.Update` so locking lives in one place.
- Errors are sentinel values checked with `errors.Is`.
