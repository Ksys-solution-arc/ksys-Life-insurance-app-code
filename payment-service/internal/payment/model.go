package payment

import "time"

type Method string

const (
	MethodUPI        Method = "UPI"
	MethodCard       Method = "CARD"
	MethodNetBanking Method = "NETBANKING"
	MethodNACH       Method = "NACH" // recurring auto-debit mandate
)

func (m Method) Valid() bool {
	switch m {
	case MethodUPI, MethodCard, MethodNetBanking, MethodNACH:
		return true
	}
	return false
}

type Status string

const (
	StatusPending  Status = "PENDING"
	StatusSuccess  Status = "SUCCESS"
	StatusFailed   Status = "FAILED"
	StatusRefunded Status = "REFUNDED"
)

// Amounts are held in paise (1 INR = 100 paise) to avoid floating-point errors.
type Payment struct {
	ID             string    `json:"id"`
	PolicyID       string    `json:"policyId"`
	CustomerID     string    `json:"customerId"`
	AmountPaise    int64     `json:"amountPaise"`
	Currency       string    `json:"currency"`
	Method         Method    `json:"method"`
	Status         Status    `json:"status"`
	GatewayRef     string    `json:"gatewayRef,omitempty"`
	FailureReason  string    `json:"failureReason,omitempty"`
	IdempotencyKey string    `json:"-"`
	CreatedAt      time.Time `json:"createdAt"`
	UpdatedAt      time.Time `json:"updatedAt"`
}

type CreatePaymentRequest struct {
	PolicyID    string `json:"policyId"`
	CustomerID  string `json:"customerId"`
	AmountPaise int64  `json:"amountPaise"`
	Method      Method `json:"method"`
}

func (r CreatePaymentRequest) Validate() string {
	switch {
	case r.PolicyID == "":
		return "policyId is required"
	case r.CustomerID == "":
		return "customerId is required"
	case r.AmountPaise <= 0:
		return "amountPaise must be positive"
	case !r.Method.Valid():
		return "method must be one of UPI, CARD, NETBANKING, NACH"
	}
	return ""
}
