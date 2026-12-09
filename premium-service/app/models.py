from datetime import date
from decimal import Decimal
from enum import Enum

from pydantic import BaseModel, Field


class ProductType(str, Enum):
    TERM_LIFE = "TermLife"
    WHOLE_LIFE = "WholeLife"
    ENDOWMENT = "Endowment"
    ULIP = "Ulip"


class Frequency(str, Enum):
    MONTHLY = "Monthly"
    QUARTERLY = "Quarterly"
    HALF_YEARLY = "HalfYearly"
    YEARLY = "Yearly"


class QuoteRequest(BaseModel):
    product_type: ProductType = Field(alias="productType")
    sum_assured: Decimal = Field(alias="sumAssured", ge=100_000)
    term_years: int = Field(alias="termYears", ge=5, le=40)
    age: int = Field(ge=18, le=65)
    smoker: bool = False
    frequency: Frequency = Frequency.YEARLY
    start_date: date | None = Field(default=None, alias="startDate")

    model_config = {"populate_by_name": True}


class Installment(BaseModel):
    number: int
    due_date: date = Field(serialization_alias="dueDate")
    amount: Decimal


class QuoteBreakdown(BaseModel):
    base_annual_premium: Decimal = Field(serialization_alias="baseAnnualPremium")
    age_factor: Decimal = Field(serialization_alias="ageFactor")
    smoker_loading: Decimal = Field(serialization_alias="smokerLoading")
    term_factor: Decimal = Field(serialization_alias="termFactor")
    annual_premium: Decimal = Field(serialization_alias="annualPremium")
    modal_factor: Decimal = Field(serialization_alias="modalFactor")
    installment_before_tax: Decimal = Field(serialization_alias="installmentBeforeTax")
    tax_rate: Decimal = Field(serialization_alias="taxRate")
    tax: Decimal


class Quote(BaseModel):
    id: str
    product_type: ProductType = Field(serialization_alias="productType")
    sum_assured: Decimal = Field(serialization_alias="sumAssured")
    term_years: int = Field(serialization_alias="termYears")
    frequency: Frequency
    installment_amount: Decimal = Field(serialization_alias="installmentAmount")
    breakdown: QuoteBreakdown
    first_year_schedule: list[Installment] = Field(serialization_alias="firstYearSchedule")
