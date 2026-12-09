# KSYS Life Insurance – Enterprise Insurance Management Platform

A polyglot microservices platform. Each service is in its own directory and uses its own
language and stack, so every team can own its service from end to end.

| # | Service | Directory | Language / Stack | Port | Base path |
|---|---------|-----------|------------------|------|-----------|
| 1 | Customer Service | `customer-service/` | **Java 21**, Spring Boot 3 | 8081 | `/api/customers` |
| 2 | Policy Service | `policy-service/` | **C# 12**, .NET 8 Minimal API | 8082 | `/api/policies` |
| 3 | Premium Service | `premium-service/` | **Python 3.12**, FastAPI | 8083 | `/api/premiums` |
| 4 | Payment Service | `payment-service/` | **Go 1.22**, standard library `net/http` | 8084 | `/api/payments` |
| 5 | Claims Service | `claims-service/` | **TypeScript**, Node.js 22 and Express | 8085 | `/api/claims` |
| 6 | Notification Service | `notification-service/` | **Rust**, Axum and Tokio | 8086 | `/api/notifications` |
| – | Customer portal + API gateway | `gateway/`, `frontend/` | NGINX, HTML/CSS/JS | **8080** | `/` sign in, `/my.html`, `/api/*` |
| – | Staff portal + API gateway | `gateway/`, `frontend/` | NGINX, HTML/CSS/JS | **8090** | `/` dashboard, claims, payments, `/api.html` |

## Why each language

- **Customer – Java/Spring Boot:** CRUD and KYC records with heavy validation. Spring is the standard stack for core enterprise records.
- **Policy – C#/.NET:** a rich domain model with lifecycle rules. .NET is strongly typed and fast, and fits enterprise policy-admin systems.
- **Premium – Python/FastAPI:** actuarial and rating logic. Python is the language actuaries and data scientists already use, so rating tables and ML models can be plugged in.
- **Payment – Go:** high concurrency, low latency, idempotent money movement in a small, static binary.
- **Claims – TypeScript/Node:** a workflow and state-machine service with lots of I/O (documents, reviewer UIs). TypeScript shares types with frontend teams.
- **Notification – Rust/Axum:** a high-throughput fan-out to email, SMS, WhatsApp and push, with very low memory use and no GC pauses.

## Architecture

```
                 ┌──────────────────────┐
  Clients ─────▶ │  API Gateway (NGINX) │ :8080
                 └──────────┬───────────┘
   ┌──────────┬─────────────┼─────────────┬─────────────┬──────────────┐
   ▼          ▼             ▼             ▼             ▼              ▼
Customer    Policy        Premium       Payment       Claims      Notification
 (Java)     (C#)          (Python)      (Go)          (TS)          (Rust)
  :8081     :8082          :8083        :8084         :8085          :8086
```

Typical business flow:

1. **Customer** onboards a customer and records KYC (PAN, Aadhaar reference).
2. **Premium** quotes a premium for a product, sum assured, term, age and smoker status.
3. **Policy** issues a policy for the customer using the quoted premium.
4. **Payment** collects the premium (UPI, card, net banking or NACH), using an idempotency key.
5. **Claims** registers and moves claims through review, approval and settlement.
6. **Notification** tells the customer at each step (policy issued, premium due, payment received, claim status).

Each service owns its data. No service reads another's database.

## Data: one PostgreSQL server, six databases

```
                    PostgreSQL 16  (container "postgres", port 5432)
 ┌─────────────┬─────────────┬─────────────┬─────────────┬─────────────┬─────────────────┐
 │ customer_db │  policy_db  │ premium_db  │ payment_db  │  claims_db  │ notification_db │
 │customer_svc │ policy_svc  │ premium_svc │ payment_svc │ claims_svc  │notification_svc │
 └─────────────┴─────────────┴─────────────┴─────────────┴─────────────┴─────────────────┘
```

- Each service has its **own database and its own login**, and can connect only to that database.
  Services share data through their APIs, never through each other's tables.
- `database/init/01-create-databases.sh` creates the six databases and logins the first time the
  PostgreSQL container starts with an empty data volume.
- Each service creates its own tables and ID sequence on start (`CREATE ... IF NOT EXISTS`).
- Data is kept in the `pgdata` Docker volume, so it survives restarts. `docker compose down -v` deletes it.
- Passwords come from `.env` (copy `.env.example`). The compose file has development defaults only.
- Without a database setting, each service falls back to an in-memory store (Customer uses
  in-memory H2), so unit tests and single-service runs need no PostgreSQL.

| Service | Database | Tables | Driver |
|---------|----------|--------|--------|
| Customer | `customer_db` | `customers` | Spring JDBC + PostgreSQL JDBC |
| Policy | `policy_db` | `policies` (nominees as JSONB) | Npgsql |
| Premium | `premium_db` | `quotes` | psycopg 3 |
| Payment | `payment_db` | `payments` (unique idempotency key) | pgx |
| Claims | `claims_db` | `claims` (documents and history as JSONB) | node-postgres |
| Notification | `notification_db` | `notifications` | SQLx |

Connect as the admin to look around:

```bash
docker compose exec postgres psql -U ksys_admin -d policy_db -c "select id, status from policies"
```

## Repository layout

```
ksys-life-insurance/
├── customer-service/       Java 21 · Spring Boot
├── policy-service/         C# · .NET 8
├── premium-service/        Python · FastAPI
├── payment-service/        Go
├── claims-service/         TypeScript · Express
├── notification-service/   Rust · Axum
├── database/init/          Creates the 6 databases and logins on first start
├── frontend/               Sign-in and New Policy pages (KSYS Life theme)
├── gateway/                NGINX routing config; also serves frontend/
├── docs/API.md             Every API endpoint (generated: scripts/gen-api-md.js)
├── start.sh                Start everything and print the addresses
├── docker-compose.yml      Runs the whole platform
└── Makefile                Shortcuts for build/test per service
```

Every service directory has its own `README.md`, `Dockerfile`, build file, source and tests,
so it can be split into its own repository later without changes.

## Running

All services with Docker:

```bash
cp .env.example .env      # then set DB_PASSWORD (letters and digits only)
./start.sh                # builds, starts, waits until healthy, prints every address
./start.sh --status       # later: what is running, and the addresses
curl http://localhost:8080/api/customers/health   # via the gateway
```

| Open | Address |
|------|---------|
| Customer portal (sign in, register, my policies) | http://localhost:8080 |
| Staff portal (dashboard, new policy, claims, payments) | http://localhost:8090 |
| API reference with live status | http://localhost:8090/api.html (also `docs/API.md`) |

Each service exposes `GET /health`. Through the gateway, use `/api/<resource>/health`.

Running one service locally: see that service's README, or use the Makefile:

```bash
make test            # run every service's tests
make test-payment    # run one service's tests
```

## Conventions shared by all services

- JSON over HTTP, `camelCase` fields, ISO-8601 dates, amounts in INR as decimal numbers.
- IDs are prefixed by type: `CUS-`, `POL-`, `PRM-` (quote), `PAY-`, `CLM-`, `NTF-`.
- Errors use one shape: `{ "error": "<code>", "message": "<human readable>" }`.
- `GET /health` returns `{ "status": "UP", "service": "<name>" }`.

## CI

Each service has a workflow in `.github/workflows/ci-<service>.yml` that runs only when that
service's folder changes. The pipeline itself lives in the separate
**ksys-Life-insurance-Centralized-CI** repository: build, tests, SonarQube, dependency scan, and a
Trivy scan of the container image, pushed to Amazon ECR (`ksys-life/<service>`) from `main`.
Both repositories live in the `Ksys-solution-arc` GitHub organization. The ECR repositories and
the push role are created by Terraform; CI only needs the `AWS_REGION` and `AWS_ROLE_ARN`
organization variables (see `docs/ecr.md` in the CI repository).

### Releasing to EKS

After an image is pushed from `main`, the same workflow opens a pull request in
**ksys-life-insurance-app-gitops** that sets the new image in **dev** (`deploy-dev` job).
A developer approves it and Argo CD deploys it to dev.

When it has been tested in dev: **Actions → Promote to prod → Run workflow → pick the service**.
That opens a pull request giving prod the version dev runs now; a release manager approves it and
Argo CD deploys it to prod. Needs the organization variable `GITOPS_APP_ID` and secret
`GITOPS_APP_PRIVATE_KEY` (GitHub App `ksys-gitops-bot`, see the app-gitops repository's README).

## Next steps

- Move schema creation to a migration tool per service (Flyway, EF Core migrations, Alembic, golang-migrate, node-pg-migrate, sqlx migrate).
- Add an event bus (Kafka or RabbitMQ) so Policy, Payment and Claims publish events that Notification consumes.
- Add authentication at the gateway (OAuth2/OIDC with JWT).
- Add OpenAPI specs per service and contract tests between services.
