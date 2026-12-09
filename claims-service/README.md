# Claims Service – TypeScript · Node.js 22 · Express

Registers claims and moves them through the review workflow.

## Run

```bash
npm install
npm run dev       # http://localhost:8085
npm test
npm run build && npm start
```

## Storage

Data is stored in PostgreSQL database `claims_db` when `DATABASE_URL` (e.g. `postgres://claims_svc:…@localhost:5432/claims_db`) is set; Docker Compose sets it. Without it, claims are kept in memory. Run the tests against the database with `TEST_DATABASE_URL=… npm test`. Each workflow step locks the claim row (`SELECT … FOR UPDATE`), so two reviewers can't change one claim at once.

## Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/health` | Health check |
| POST | `/api/claims` | Submit a claim |
| GET | `/api/claims?policyId=…&status=…` | List claims |
| GET | `/api/claims/{id}` | Get a claim with its full history |
| POST | `/api/claims/{id}/documents` | Attach documents: `{"documents":["BANK_PROOF"]}` |
| POST | `/api/claims/{id}/{action}` | Workflow action, optional `{"note":"…","approvedAmount":…}` |

## Workflow

```
SUBMITTED ──review──▶ UNDER_REVIEW ──approve──▶ APPROVED ──settle──▶ SETTLED
                        │      ▲   └──reject──▶ REJECTED
                 requestInfo  review
                        ▼      │
                     INFO_REQUESTED
```

A claim can only be approved once its type's required documents are attached:

| Claim type | Required documents |
|-----------|--------------------|
| DEATH | DEATH_CERTIFICATE, CLAIM_FORM, NOMINEE_ID, BANK_PROOF |
| MATURITY | CLAIM_FORM, BANK_PROOF |
| SURRENDER | SURRENDER_FORM, BANK_PROOF |
| RIDER | CLAIM_FORM, MEDICAL_RECORDS, BANK_PROOF |

Every transition is recorded in `history` for audit.

## Code layout

```
src/domain.ts          Types, transition table, document rules
src/claimsService.ts   Workflow engine and store
src/app.ts             Express routes and error mapping
src/index.ts           Entry point
test/claims.test.ts    Workflow tests (node:test)
```

## TypeScript conventions for this service

- `strict` mode, ES modules, union string types instead of enums.
- Workflow rules are data (`TRANSITIONS`, `REQUIRED_DOCUMENTS`), so business can change them without touching the engine.
- Domain errors are `ClaimError` with an HTTP status, mapped once in the Express error handler.
