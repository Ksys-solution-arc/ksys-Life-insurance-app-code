# Premium Service – Python 3.12 · FastAPI

Quotes premiums and builds installment schedules. This is where actuarial rating logic lives.

> The rate tables in `app/calculator.py` are **illustrative placeholders**. Replace them with
> your approved rate tables before any real use.

## Run

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8083   # docs at http://localhost:8083/docs
python -m pytest
```

## Storage

Data is stored in PostgreSQL database `premium_db` when `DATABASE_URL` (e.g. `postgresql://premium_svc:…@localhost:5432/premium_db`) is set; Docker Compose sets it. Without it, quotes are kept in memory. Run the tests against the database with `DATABASE_URL=… python -m pytest`.

## Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/health` | Health check |
| POST | `/api/premiums/quote` | Price a policy and return the first-year schedule |
| GET | `/api/premiums/quote/{id}` | Fetch a saved quote |
| GET | `/api/premiums/rates` | Current rate table and factors |

## How a premium is built

```
annual   = sumAssured / 1000 × baseRate[product] × ageFactor × smokerLoading × termFactor
install. = annual × modalFactor[frequency]
total    = install. + install. × TAX_RATE
```

- **Age factor:** grows 7% a year over age 25 for term life, 2% for other products.
- **Smoker loading:** ×1.5 term life, ×1.2 others.
- **Eligibility:** entry age 18–65; maximum age at maturity 85 (term), 100 (whole life), 75 (endowment, ULIP).
- **Tax:** set by the `TAX_RATE` environment variable. It defaults to `0.0` because GST on
  individual life insurance premiums in India was exempted from 22 Sep 2025. Confirm with your tax team.

## Example

```bash
curl -X POST localhost:8083/api/premiums/quote -H 'Content-Type: application/json' -d '{
  "productType":"TermLife","sumAssured":5000000,"termYears":25,"age":32,
  "smoker":false,"frequency":"Monthly"}'
```

## Python conventions for this service

- Pydantic models with camelCase aliases on the wire, snake_case in code.
- All money in `Decimal`, rounded half-up to 2 places. Never `float`.
- Rating logic is pure functions in `calculator.py`, so it can be tested without HTTP.
