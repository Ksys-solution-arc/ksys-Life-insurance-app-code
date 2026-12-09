# Policy Service – C# 12 · .NET 8 Minimal API

Owns life policies: issuance, nominees and the policy lifecycle.

## Run

```bash
dotnet run            # http://localhost:8082
```

## Storage

Data is stored in PostgreSQL database `policy_db` when `ConnectionStrings__PolicyDb` (an Npgsql connection string) is set; Docker Compose sets it. Without it, policies are kept in memory. The table is created by `Domain/PostgresPolicyStore.cs`.

## Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/health` | Health check |
| POST | `/api/policies` | Issue a policy (status `Proposed`) |
| GET | `/api/policies?customerId=CUS-…` | List policies, optionally by customer |
| GET | `/api/policies/{id}` | Get one policy |
| POST | `/api/policies/{id}/{action}` | Lifecycle action (see below) |

## Lifecycle

```
Proposed ──activate──▶ Active ──mature──▶ Matured
   │                    │  ▲
 cancel               lapse reinstate
   ▼                    ▼  │
Cancelled             Lapsed
                 Active/Lapsed ──surrender──▶ Surrendered
```

Activating sets the commencement date to today and the maturity date to today plus the term.
Invalid transitions return `409 INVALID_TRANSITION`.

Products: `TermLife`, `WholeLife`, `Endowment`, `Ulip`.
Frequencies: `Monthly`, `Quarterly`, `HalfYearly`, `Yearly`.

## Example

```bash
curl -X POST localhost:8082/api/policies -H 'Content-Type: application/json' -d '{
  "customerId":"CUS-100001","productType":"TermLife","sumAssured":5000000,"termYears":25,
  "premiumAmount":1250,"premiumFrequency":"Monthly",
  "nominees":[{"name":"Ravi Rao","relationship":"Spouse","sharePercent":100}]}'
```

## Code layout

```
Program.cs                 Endpoint wiring
Domain/Policy.cs           Records and enums
Domain/PolicyRepository.cs Store and lifecycle rules
```

## C# conventions for this service

- Records with `with` expressions for immutable updates; nullable reference types on.
- Lifecycle rules live in one transition table, not scattered `if` statements.
- Enums serialized as strings.
