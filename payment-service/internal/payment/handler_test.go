package payment

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func newServer() *httptest.Server {
	return httptest.NewServer(NewHandler(NewStore(), SimulatedGateway{}).Routes())
}

func post(t *testing.T, url, body, idemKey string) (*http.Response, Payment) {
	t.Helper()
	req, _ := http.NewRequest(http.MethodPost, url, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if idemKey != "" {
		req.Header.Set("Idempotency-Key", idemKey)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var p Payment
	_ = json.NewDecoder(resp.Body).Decode(&p)
	return resp, p
}

const validBody = `{"policyId":"POL-1","customerId":"CUS-1","amountPaise":125000,"method":"UPI"}`

func TestSuccessfulPayment(t *testing.T) {
	srv := newServer()
	defer srv.Close()

	resp, p := post(t, srv.URL+"/api/payments", validBody, "k1")
	if resp.StatusCode != http.StatusCreated || p.Status != StatusSuccess {
		t.Fatalf("got %d %s", resp.StatusCode, p.Status)
	}
}

func TestIdempotentRetryDoesNotDoubleCharge(t *testing.T) {
	srv := newServer()
	defer srv.Close()

	_, first := post(t, srv.URL+"/api/payments", validBody, "same-key")
	resp, second := post(t, srv.URL+"/api/payments", validBody, "same-key")
	if resp.StatusCode != http.StatusOK || first.ID != second.ID {
		t.Fatalf("expected replay of %s, got %d %s", first.ID, resp.StatusCode, second.ID)
	}
}

func TestDeclinedPayment(t *testing.T) {
	srv := newServer()
	defer srv.Close()

	body := strings.Replace(validBody, "125000", "125013", 1)
	_, p := post(t, srv.URL+"/api/payments", body, "")
	if p.Status != StatusFailed || p.FailureReason == "" {
		t.Fatalf("expected FAILED, got %s", p.Status)
	}
}

func TestRefundOnlyOnce(t *testing.T) {
	srv := newServer()
	defer srv.Close()

	_, p := post(t, srv.URL+"/api/payments", validBody, "")
	resp, r := post(t, srv.URL+"/api/payments/"+p.ID+"/refund", "", "")
	if resp.StatusCode != http.StatusOK || r.Status != StatusRefunded {
		t.Fatalf("refund failed: %d %s", resp.StatusCode, r.Status)
	}
	resp, _ = post(t, srv.URL+"/api/payments/"+p.ID+"/refund", "", "")
	if resp.StatusCode != http.StatusConflict {
		t.Fatalf("second refund should be 409, got %d", resp.StatusCode)
	}
}

func TestValidation(t *testing.T) {
	srv := newServer()
	defer srv.Close()

	resp, _ := post(t, srv.URL+"/api/payments", `{"policyId":"POL-1","customerId":"CUS-1","amountPaise":100,"method":"CASH"}`, "")
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", resp.StatusCode)
	}
}
