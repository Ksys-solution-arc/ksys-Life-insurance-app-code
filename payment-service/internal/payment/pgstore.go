package payment

import (
	"database/sql"
	"errors"
	"fmt"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib" // registers the "pgx" database/sql driver
)

const schema = `
CREATE SEQUENCE IF NOT EXISTS payment_seq START 900001;
CREATE TABLE IF NOT EXISTS payments (
    id              TEXT PRIMARY KEY,
    policy_id       TEXT NOT NULL,
    customer_id     TEXT NOT NULL,
    amount_paise    BIGINT NOT NULL CHECK (amount_paise > 0),
    currency        CHAR(3) NOT NULL DEFAULT 'INR',
    method          TEXT NOT NULL,
    status          TEXT NOT NULL,
    gateway_ref     TEXT,
    failure_reason  TEXT,
    idempotency_key TEXT UNIQUE,
    created_at      TIMESTAMPTZ NOT NULL,
    updated_at      TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS payments_policy_id_idx ON payments (policy_id);
`

const columns = `id, policy_id, customer_id, amount_paise, currency, method, status,
	COALESCE(gateway_ref, ''), COALESCE(failure_reason, ''), COALESCE(idempotency_key, ''),
	created_at, updated_at`

// PgStore keeps payments in payment_db.
type PgStore struct{ db *sql.DB }

// OpenPgStore connects, waits for the database and creates the schema if needed.
func OpenPgStore(url string) (*PgStore, error) {
	db, err := sql.Open("pgx", url)
	if err != nil {
		return nil, err
	}
	var lastErr error
	for i := 0; i < 30; i++ {
		if lastErr = db.Ping(); lastErr == nil {
			break
		}
		time.Sleep(time.Second)
	}
	if lastErr != nil {
		return nil, fmt.Errorf("connecting to payment database: %w", lastErr)
	}
	if _, err := db.Exec(schema); err != nil {
		return nil, fmt.Errorf("creating payment schema: %w", err)
	}
	return &PgStore{db: db}, nil
}

type scanner interface{ Scan(dest ...any) error }

func scanPayment(row scanner) (Payment, error) {
	var p Payment
	err := row.Scan(&p.ID, &p.PolicyID, &p.CustomerID, &p.AmountPaise, &p.Currency, &p.Method,
		&p.Status, &p.GatewayRef, &p.FailureReason, &p.IdempotencyKey, &p.CreatedAt, &p.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return p, ErrNotFound
	}
	p.CreatedAt, p.UpdatedAt = p.CreatedAt.UTC(), p.UpdatedAt.UTC()
	return p, err
}

func nullIfEmpty(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func (s *PgStore) Create(req CreatePaymentRequest, idemKey string) (Payment, bool, error) {
	now := time.Now().UTC()
	p, err := scanPayment(s.db.QueryRow(`
		INSERT INTO payments (id, policy_id, customer_id, amount_paise, currency, method, status,
		                      idempotency_key, created_at, updated_at)
		VALUES ('PAY-' || nextval('payment_seq'), $1, $2, $3, 'INR', $4, $5, $6, $7, $7)
		ON CONFLICT (idempotency_key) DO NOTHING
		RETURNING `+columns,
		req.PolicyID, req.CustomerID, req.AmountPaise, string(req.Method), string(StatusPending),
		nullIfEmpty(idemKey), now))
	if err == nil {
		return p, true, nil
	}
	if !errors.Is(err, ErrNotFound) {
		return Payment{}, false, err
	}
	// The idempotency key already exists: return the original payment.
	p, err = scanPayment(s.db.QueryRow(`SELECT `+columns+` FROM payments WHERE idempotency_key = $1`, idemKey))
	return p, false, err
}

func (s *PgStore) Get(id string) (Payment, error) {
	return scanPayment(s.db.QueryRow(`SELECT `+columns+` FROM payments WHERE id = $1`, id))
}

func (s *PgStore) ListByPolicy(policyID string) ([]Payment, error) {
	rows, err := s.db.Query(`SELECT `+columns+` FROM payments
		WHERE $1 = '' OR policy_id = $1 ORDER BY created_at`, policyID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Payment{}
	for rows.Next() {
		p, err := scanPayment(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *PgStore) Update(id string, fn func(p *Payment) error) (Payment, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return Payment{}, err
	}
	defer tx.Rollback() //nolint:errcheck // no-op after Commit

	p, err := scanPayment(tx.QueryRow(`SELECT `+columns+` FROM payments WHERE id = $1 FOR UPDATE`, id))
	if err != nil {
		return Payment{}, err
	}
	original := p
	if err := fn(&p); err != nil {
		return original, err
	}
	p.UpdatedAt = time.Now().UTC()
	if _, err := tx.Exec(`UPDATE payments SET status = $2, gateway_ref = $3, failure_reason = $4,
		updated_at = $5 WHERE id = $1`,
		p.ID, string(p.Status), nullIfEmpty(p.GatewayRef), nullIfEmpty(p.FailureReason), p.UpdatedAt); err != nil {
		return original, err
	}
	return p, tx.Commit()
}
