import os
from datetime import date
from decimal import Decimal

from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse

from . import calculator
from .models import Quote, QuoteRequest
from .store import MemoryQuoteStore, PgQuoteStore, QuoteStore

# GST on individual life insurance premiums was exempted in India from 22 Sep 2025.
# Keep it configurable so the rate can be changed without a code release.
TAX_RATE = Decimal(os.getenv("TAX_RATE", "0.0"))

app = FastAPI(title="KSYS Premium Service", version="1.0.0")

# premium_db when DATABASE_URL is set, otherwise in memory (tests, quick local runs).
_db_url = os.getenv("DATABASE_URL")
store: QuoteStore = PgQuoteStore(_db_url) if _db_url else MemoryQuoteStore()


@app.exception_handler(calculator.EligibilityError)
async def eligibility_handler(_, exc: calculator.EligibilityError):
    return JSONResponse(status_code=422, content={"error": "NOT_ELIGIBLE", "message": str(exc)})


@app.get("/health")
def health():
    return {"status": "UP", "service": "premium-service"}


@app.post("/api/premiums/quote", status_code=201, response_model_by_alias=True)
def create_quote(req: QuoteRequest) -> Quote:
    installment, breakdown = calculator.calculate(req, TAX_RATE)
    return store.save(lambda quote_id: Quote(
        id=quote_id,
        product_type=req.product_type,
        sum_assured=req.sum_assured,
        term_years=req.term_years,
        frequency=req.frequency,
        installment_amount=installment,
        breakdown=breakdown,
        first_year_schedule=calculator.first_year_schedule(
            req.start_date or date.today(), req.frequency, installment
        ),
    ))


@app.get("/api/premiums/quote/{quote_id}", response_model_by_alias=True)
def get_quote(quote_id: str) -> Quote:
    quote = store.get(quote_id)
    if quote is None:
        raise HTTPException(status_code=404, detail=f"Quote {quote_id} not found")
    return quote


@app.get("/api/premiums/rates")
def rate_table():
    return {
        "baseRatePer1000": {k.value: v for k, v in calculator.BASE_RATE_PER_1000.items()},
        "modalFactor": {k.value: v for k, v in calculator.MODAL_FACTOR.items()},
        "maxAgeAtMaturity": {k.value: v for k, v in calculator.MAX_AGE_AT_MATURITY.items()},
        "taxRate": TAX_RATE,
    }
