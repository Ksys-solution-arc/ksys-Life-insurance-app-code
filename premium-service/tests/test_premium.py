from decimal import Decimal

from fastapi.testclient import TestClient

from app import calculator
from app.main import app
from app.models import Frequency, ProductType, QuoteRequest

client = TestClient(app)


def term_request(**overrides) -> QuoteRequest:
    data = dict(productType="TermLife", sumAssured=5_000_000, termYears=20, age=30,
                smoker=False, frequency="Yearly")
    data.update(overrides)
    return QuoteRequest(**data)


def test_smoker_pays_more():
    non, _ = calculator.calculate(term_request(), Decimal("0"))
    smk, _ = calculator.calculate(term_request(smoker=True), Decimal("0"))
    assert smk > non


def test_older_pays_more():
    young, _ = calculator.calculate(term_request(age=25), Decimal("0"))
    old, _ = calculator.calculate(term_request(age=45), Decimal("0"))
    assert old > young


def test_monthly_installments_cost_slightly_more_per_year():
    yearly, _ = calculator.calculate(term_request(), Decimal("0"))
    monthly, _ = calculator.calculate(term_request(frequency="Monthly"), Decimal("0"))
    assert monthly * 12 > yearly


def test_tax_is_applied():
    amount, breakdown = calculator.calculate(term_request(), Decimal("0.18"))
    assert breakdown.tax == (breakdown.installment_before_tax * Decimal("0.18")).quantize(Decimal("0.01"))
    assert amount == breakdown.installment_before_tax + breakdown.tax


def test_quote_endpoint_returns_schedule():
    resp = client.post("/api/premiums/quote", json={
        "productType": "TermLife", "sumAssured": 5000000, "termYears": 20, "age": 30,
        "frequency": "Quarterly", "startDate": "2027-01-15"})
    assert resp.status_code == 201
    body = resp.json()
    assert body["id"].startswith("PRM-")
    assert len(body["firstYearSchedule"]) == 4
    assert body["firstYearSchedule"][1]["dueDate"] == "2027-04-15"

    again = client.get(f"/api/premiums/quote/{body['id']}")
    assert again.status_code == 200


def test_age_at_maturity_limit():
    resp = client.post("/api/premiums/quote", json={
        "productType": "Endowment", "sumAssured": 500000, "termYears": 20, "age": 60})
    assert resp.status_code == 422
    assert resp.json()["error"] == "NOT_ELIGIBLE"


def test_enum_values():
    assert ProductType("Ulip") is ProductType.ULIP
    assert Frequency("HalfYearly") is Frequency.HALF_YEARLY
