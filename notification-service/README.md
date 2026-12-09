# Notification Service – Rust · Axum · Tokio

Sends customer messages over email, SMS, WhatsApp and push from fixed templates.

## Run

```bash
cargo run         # http://localhost:8086
cargo test
```

## Storage

Data is stored in PostgreSQL database `notification_db` when `DATABASE_URL` (e.g. `postgres://notification_svc:…@localhost:5432/notification_db`) is set; Docker Compose sets it. Without it, notifications are kept in memory. Run the tests against the database with `TEST_DATABASE_URL=… cargo test`.

## Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/health` | Health check |
| POST | `/api/notifications` | Render a template and send it on one or more channels |
| GET | `/api/notifications?customerId=…` | List sent notifications |
| GET | `/api/notifications/{id}` | Get one notification |

Channels: `EMAIL`, `SMS`, `WHATSAPP`, `PUSH`.

| Template | Variables |
|----------|-----------|
| `POLICY_ISSUED` | name, policyId, sumAssured |
| `PREMIUM_DUE` | name, policyId, amount, dueDate |
| `PAYMENT_RECEIVED` | name, policyId, amount, paymentId |
| `PAYMENT_FAILED` | name, policyId, amount |
| `CLAIM_STATUS_CHANGED` | name, claimId, status |

Missing variables are rejected with `400` and their names, so no customer ever gets a message
with `{placeholders}` in it.

## Example

```bash
curl -X POST localhost:8086/api/notifications -H 'Content-Type: application/json' -d '{
  "customerId":"CUS-100001","recipient":"+919876543210","channels":["SMS","WHATSAPP"],
  "template":"PREMIUM_DUE",
  "variables":{"name":"Asha","policyId":"POL-500001","amount":"1250","dueDate":"2027-01-15"}}'
```

## Code layout

```
src/main.rs        Routes, state, concurrent channel fan-out
src/templates.rs   Channels, templates and rendering
```

## Rust conventions for this service

- Enums for channels and templates, so an unknown value fails at deserialization.
- Each channel is sent on its own Tokio task; one failing channel does not block the others.
- `dispatch()` is the single place to plug in real providers (SES/SMTP, SMS gateway, WhatsApp Business API, FCM).
