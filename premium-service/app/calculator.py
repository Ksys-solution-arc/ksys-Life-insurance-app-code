"""Premium rating engine.

The rates below are ILLUSTRATIVE placeholders, not filed actuarial tables. Replace
BASE_RATE_PER_1000 and the factor functions with your approved rate tables.
"""

from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from dateutil.relativedelta import relativedelta

from .models import Frequency, Installment, ProductType, QuoteBreakdown, QuoteRequest

# Annual premium per 1,000 of sum assured for a 25-year-old non-smoker.
BASE_RATE_PER_1000: dict[ProductType, Decimal] = {
    ProductType.TERM_LIFE: Decimal("1.20"),
    ProductType.WHOLE_LIFE: Decimal("18.00"),
    ProductType.ENDOWMENT: Decimal("45.00"),
    ProductType.ULIP: Decimal("60.00"),
}

# Share of the annual premium charged per installment (includes a small loading for
# paying more often).
MODAL_FACTOR: dict[Frequency, Decimal] = {
    Frequency.YEARLY: Decimal("1.0000"),
    Frequency.HALF_YEARLY: Decimal("0.5100"),
    Frequency.QUARTERLY: Decimal("0.2600"),
    Frequency.MONTHLY: Decimal("0.0875"),
}

INSTALLMENTS_PER_YEAR = {
    Frequency.YEARLY: 1,
    Frequency.HALF_YEARLY: 2,
    Frequency.QUARTERLY: 4,
    Frequency.MONTHLY: 12,
}

MAX_AGE_AT_MATURITY = {
    ProductType.TERM_LIFE: 85,
    ProductType.WHOLE_LIFE: 100,
    ProductType.ENDOWMENT: 75,
    ProductType.ULIP: 75,
}

TWO_PLACES = Decimal("0.01")
FOUR_PLACES = Decimal("0.0001")


class EligibilityError(ValueError):
    pass


def _money(value: Decimal) -> Decimal:
    return value.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def age_factor(product: ProductType, age: int) -> Decimal:
    # Mortality-driven products rise faster with age.
    growth = Decimal("1.07") if product == ProductType.TERM_LIFE else Decimal("1.02")
    years_over_25 = max(0, age - 25)
    return (growth ** years_over_25).quantize(FOUR_PLACES)


def smoker_loading(product: ProductType, smoker: bool) -> Decimal:
    if not smoker:
        return Decimal("1.00")
    return Decimal("1.50") if product == ProductType.TERM_LIFE else Decimal("1.20")


def term_factor(product: ProductType, term_years: int) -> Decimal:
    if product == ProductType.TERM_LIFE:
        # Longer cover runs into older ages.
        return (Decimal("1") + Decimal("0.01") * (term_years - 10)).quantize(FOUR_PLACES)
    if product == ProductType.ENDOWMENT:
        # Savings spread over more years means a lower yearly premium.
        return (Decimal("20") / Decimal(term_years)).sqrt().quantize(FOUR_PLACES)
    return Decimal("1.0000")


def check_eligibility(req: QuoteRequest) -> None:
    limit = MAX_AGE_AT_MATURITY[req.product_type]
    if req.age + req.term_years > limit:
        raise EligibilityError(
            f"Age at maturity {req.age + req.term_years} exceeds {limit} for {req.product_type.value}"
        )


def calculate(req: QuoteRequest, tax_rate: Decimal) -> tuple[Decimal, QuoteBreakdown]:
    check_eligibility(req)

    base = req.sum_assured / Decimal(1000) * BASE_RATE_PER_1000[req.product_type]
    af = age_factor(req.product_type, req.age)
    sl = smoker_loading(req.product_type, req.smoker)
    tf = term_factor(req.product_type, req.term_years)
    annual = _money(base * af * sl * tf)

    mf = MODAL_FACTOR[req.frequency]
    before_tax = _money(annual * mf)
    tax = _money(before_tax * tax_rate)
    installment = before_tax + tax

    breakdown = QuoteBreakdown(
        base_annual_premium=_money(base),
        age_factor=af,
        smoker_loading=sl,
        term_factor=tf,
        annual_premium=annual,
        modal_factor=mf,
        installment_before_tax=before_tax,
        tax_rate=tax_rate,
        tax=tax,
    )
    return installment, breakdown


def first_year_schedule(start: date, frequency: Frequency, amount: Decimal) -> list[Installment]:
    count = INSTALLMENTS_PER_YEAR[frequency]
    step_months = 12 // count
    return [
        Installment(number=i + 1, due_date=start + relativedelta(months=step_months * i), amount=amount)
        for i in range(count)
    ]
