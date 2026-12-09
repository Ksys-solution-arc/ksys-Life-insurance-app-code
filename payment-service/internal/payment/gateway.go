package payment

import "fmt"

// Gateway is the boundary to a real payment provider (Razorpay, PayU, a bank's NACH API...).
type Gateway interface {
	Charge(p Payment) (gatewayRef string, err error)
	Refund(p Payment) error
}

// SimulatedGateway approves every charge except amounts ending in 13 paise, which lets
// tests and demos exercise the failure path.
type SimulatedGateway struct{}

func (SimulatedGateway) Charge(p Payment) (string, error) {
	if p.AmountPaise%100 == 13 {
		return "", fmt.Errorf("declined by issuer")
	}
	return "SIM-" + p.ID, nil
}

func (SimulatedGateway) Refund(Payment) error { return nil }
