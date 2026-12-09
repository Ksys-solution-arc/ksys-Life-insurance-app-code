package payment

import (
	"errors"
	"fmt"
	"sync"
	"sync/atomic"
	"time"
)

var (
	ErrNotFound      = errors.New("payment not found")
	ErrNotRefundable = errors.New("only successful payments can be refunded")
)

// Repository is where payments are kept. PgStore (payment_db) is used when DATABASE_URL
// is set; MemoryStore otherwise (tests, quick local runs).
type Repository interface {
	// Create stores a new PENDING payment. If the idempotency key was seen before, it
	// returns the original payment and created=false.
	Create(req CreatePaymentRequest, idemKey string) (p Payment, created bool, err error)
	Get(id string) (Payment, error)
	ListByPolicy(policyID string) ([]Payment, error)
	// Update loads the payment, applies fn and saves it atomically. If fn returns an
	// error nothing is saved.
	Update(id string, fn func(p *Payment) error) (Payment, error)
}

// MemoryStore is an in-memory, concurrency-safe Repository.
type MemoryStore struct {
	mu        sync.RWMutex
	byID      map[string]*Payment
	byIdemKey map[string]string
	seq       atomic.Int64
}

func NewStore() *MemoryStore {
	s := &MemoryStore{byID: map[string]*Payment{}, byIdemKey: map[string]string{}}
	s.seq.Store(900000)
	return s
}

func (s *MemoryStore) Create(req CreatePaymentRequest, idemKey string) (Payment, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if idemKey != "" {
		if id, ok := s.byIdemKey[idemKey]; ok {
			return *s.byID[id], false, nil
		}
	}
	now := time.Now().UTC()
	np := &Payment{
		ID:             fmt.Sprintf("PAY-%d", s.seq.Add(1)),
		PolicyID:       req.PolicyID,
		CustomerID:     req.CustomerID,
		AmountPaise:    req.AmountPaise,
		Currency:       "INR",
		Method:         req.Method,
		Status:         StatusPending,
		IdempotencyKey: idemKey,
		CreatedAt:      now,
		UpdatedAt:      now,
	}
	s.byID[np.ID] = np
	if idemKey != "" {
		s.byIdemKey[idemKey] = np.ID
	}
	return *np, true, nil
}

func (s *MemoryStore) Get(id string) (Payment, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	p, ok := s.byID[id]
	if !ok {
		return Payment{}, ErrNotFound
	}
	return *p, nil
}

func (s *MemoryStore) ListByPolicy(policyID string) ([]Payment, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := []Payment{}
	for _, p := range s.byID {
		if policyID == "" || p.PolicyID == policyID {
			out = append(out, *p)
		}
	}
	return out, nil
}

func (s *MemoryStore) Update(id string, fn func(p *Payment) error) (Payment, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	p, ok := s.byID[id]
	if !ok {
		return Payment{}, ErrNotFound
	}
	draft := *p
	if err := fn(&draft); err != nil {
		return *p, err
	}
	draft.UpdatedAt = time.Now().UTC()
	*p = draft
	return draft, nil
}
