package payment

import (
	"encoding/json"
	"errors"
	"net/http"
)

type Handler struct {
	store   Repository
	gateway Gateway
}

func NewHandler(store Repository, gateway Gateway) *Handler {
	return &Handler{store: store, gateway: gateway}
}

func (h *Handler) Routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", h.health)
	mux.HandleFunc("POST /api/payments", h.create)
	mux.HandleFunc("GET /api/payments", h.list)
	mux.HandleFunc("GET /api/payments/{id}", h.get)
	mux.HandleFunc("POST /api/payments/{id}/refund", h.refund)
	return mux
}

func (h *Handler) health(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "UP", "service": "payment-service"})
}

// create records the payment and charges it synchronously through the gateway.
// Clients should send an Idempotency-Key header so retries never double-charge.
func (h *Handler) create(w http.ResponseWriter, r *http.Request) {
	var req CreatePaymentRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST", "invalid JSON body")
		return
	}
	if msg := req.Validate(); msg != "" {
		writeError(w, http.StatusBadRequest, "VALIDATION_FAILED", msg)
		return
	}

	p, created, err := h.store.Create(req, r.Header.Get("Idempotency-Key"))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "could not save the payment")
		return
	}
	if !created {
		writeJSON(w, http.StatusOK, p) // replay of an earlier request
		return
	}

	ref, chargeErr := h.gateway.Charge(p)
	p, err = h.store.Update(p.ID, func(p *Payment) error {
		if chargeErr != nil {
			p.Status, p.FailureReason = StatusFailed, chargeErr.Error()
		} else {
			p.Status, p.GatewayRef = StatusSuccess, ref
		}
		return nil
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "charged, but could not save the result; check payment "+p.ID)
		return
	}
	writeJSON(w, http.StatusCreated, p)
}

func (h *Handler) list(w http.ResponseWriter, r *http.Request) {
	list, err := h.store.ListByPolicy(r.URL.Query().Get("policyId"))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "could not list payments")
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (h *Handler) get(w http.ResponseWriter, r *http.Request) {
	p, err := h.store.Get(r.PathValue("id"))
	if errors.Is(err, ErrNotFound) {
		writeError(w, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "STORE_ERROR", "could not load the payment")
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func (h *Handler) refund(w http.ResponseWriter, r *http.Request) {
	p, err := h.store.Update(r.PathValue("id"), func(p *Payment) error {
		if p.Status != StatusSuccess {
			return ErrNotRefundable
		}
		if err := h.gateway.Refund(*p); err != nil {
			return err
		}
		p.Status = StatusRefunded
		return nil
	})
	switch {
	case errors.Is(err, ErrNotFound):
		writeError(w, http.StatusNotFound, "NOT_FOUND", err.Error())
	case errors.Is(err, ErrNotRefundable):
		writeError(w, http.StatusConflict, "NOT_REFUNDABLE", err.Error())
	case err != nil:
		writeError(w, http.StatusBadGateway, "GATEWAY_ERROR", err.Error())
	default:
		writeJSON(w, http.StatusOK, p)
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]string{"error": code, "message": msg})
}
