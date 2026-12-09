"""Where quotes are kept.

PgQuoteStore (premium_db) is used when DATABASE_URL is set; MemoryQuoteStore otherwise.
The id is allocated by the store, so quote numbers stay unique across restarts.
"""

import itertools
import json
import threading
import time
from typing import Callable, Protocol

from .models import Quote

SCHEMA = """
CREATE SEQUENCE IF NOT EXISTS quote_seq START 700001;
CREATE TABLE IF NOT EXISTS quotes (
    id           TEXT PRIMARY KEY,
    product_type TEXT NOT NULL,
    sum_assured  NUMERIC(14, 2) NOT NULL,
    term_years   INT NOT NULL,
    frequency    TEXT NOT NULL,
    installment  NUMERIC(14, 2) NOT NULL,
    quote        JSONB NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
"""


class QuoteStore(Protocol):
    def save(self, build: Callable[[str], Quote]) -> Quote: ...
    def get(self, quote_id: str) -> Quote | None: ...


class MemoryQuoteStore:
    def __init__(self) -> None:
        self._quotes: dict[str, Quote] = {}
        self._seq = itertools.count(700001)
        self._lock = threading.Lock()

    def save(self, build: Callable[[str], Quote]) -> Quote:
        with self._lock:
            quote = build(f"PRM-{next(self._seq)}")
            self._quotes[quote.id] = quote
        return quote

    def get(self, quote_id: str) -> Quote | None:
        return self._quotes.get(quote_id)


class PgQuoteStore:
    def __init__(self, url: str) -> None:
        import psycopg
        from psycopg_pool import ConnectionPool

        # Wait for the database with plain connections first: a pool that fails to open
        # closes itself and cannot be reopened, so it is created only once the database answers.
        last_error: Exception | None = None
        for _ in range(60):
            try:
                with psycopg.connect(url, connect_timeout=3):
                    break
            except psycopg.OperationalError as exc:
                last_error = exc
                time.sleep(1)
        else:
            raise RuntimeError(f"cannot connect to premium database: {last_error}")

        self._pool = ConnectionPool(url, min_size=1, max_size=5, open=False)
        self._pool.open(wait=True, timeout=30)
        with self._pool.connection() as conn:
            conn.execute(SCHEMA)

    def save(self, build: Callable[[str], Quote]) -> Quote:
        with self._pool.connection() as conn:
            (n,) = conn.execute("SELECT nextval('quote_seq')").fetchone()
            quote = build(f"PRM-{n}")
            conn.execute(
                """INSERT INTO quotes (id, product_type, sum_assured, term_years, frequency, installment, quote)
                   VALUES (%s, %s, %s, %s, %s, %s, %s::jsonb)""",
                (
                    quote.id,
                    quote.product_type.value,
                    quote.sum_assured,
                    quote.term_years,
                    quote.frequency.value,
                    quote.installment_amount,
                    quote.model_dump_json(),
                ),
            )
        return quote

    def get(self, quote_id: str) -> Quote | None:
        with self._pool.connection() as conn:
            row = conn.execute("SELECT quote FROM quotes WHERE id = %s", (quote_id,)).fetchone()
        if row is None:
            return None
        data = row[0] if isinstance(row[0], dict) else json.loads(row[0])
        return Quote.model_validate(data)
