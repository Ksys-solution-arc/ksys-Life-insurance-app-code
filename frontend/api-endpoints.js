// Every endpoint of the six services, as reached through the gateway.
// Used by api.html. docs/API.md is generated from this list: node scripts/gen-api-md.js frontend/api-endpoints.js docs/API.md
window.KSYS_ENDPOINTS = [
  {
    service: "Customer", language: "Java 21 · Spring Boot", port: 8081, base: "/api/customers", database: "customer_db",
    endpoints: [
      ["GET", "/api/customers/health", "Health check"],
      ["POST", "/api/customers", "Onboard a customer. KYC starts as PENDING. 409 if the PAN already exists."],
      ["GET", "/api/customers", "List all customers"],
      ["GET", "/api/customers/{id}", "Get one customer"],
      ["PUT", "/api/customers/{id}", "Update a customer's details"],
      ["PATCH", "/api/customers/{id}/kyc", "Set KYC status: {\"status\":\"VERIFIED\" | \"PENDING\" | \"REJECTED\"}"],
      ["POST", "/api/customers/{id}/verify", "Check identity for registration: {dateOfBirth, phone} → {verified: true|false}"],
      ["DELETE", "/api/customers/{id}", "Remove a customer"],
    ],
  },
  {
    service: "Policy", language: "C# · .NET 8", port: 8082, base: "/api/policies", database: "policy_db",
    endpoints: [
      ["GET", "/api/policies/health", "Health check"],
      ["POST", "/api/policies", "Issue a policy (status Proposed) with nominees"],
      ["GET", "/api/policies?customerId={id}", "List policies, optionally for one customer"],
      ["GET", "/api/policies/{id}", "Get one policy"],
      ["POST", "/api/policies/{id}/{action}", "Lifecycle: activate, lapse, reinstate, surrender, mature, cancel. 409 if not allowed."],
    ],
  },
  {
    service: "Premium", language: "Python 3.12 · FastAPI", port: 8083, base: "/api/premiums", database: "premium_db",
    endpoints: [
      ["GET", "/api/premiums/health", "Health check"],
      ["POST", "/api/premiums/quote", "Price a policy: {productType, sumAssured, termYears, age, smoker, frequency}. 422 if not eligible."],
      ["GET", "/api/premiums/quote/{id}", "Get a saved quote"],
      ["GET", "/api/premiums/rates", "Current rate table, modal factors and tax rate"],
    ],
  },
  {
    service: "Payment", language: "Go 1.22", port: 8084, base: "/api/payments", database: "payment_db",
    endpoints: [
      ["GET", "/api/payments/health", "Health check"],
      ["POST", "/api/payments", "Collect a premium: {policyId, customerId, amountPaise, method}. Send an Idempotency-Key header."],
      ["GET", "/api/payments?policyId={id}", "List payments, optionally for one policy"],
      ["GET", "/api/payments/{id}", "Get one payment"],
      ["POST", "/api/payments/{id}/refund", "Refund a successful payment. 409 if not refundable."],
    ],
  },
  {
    service: "Claims", language: "TypeScript · Node.js 22", port: 8085, base: "/api/claims", database: "claims_db",
    endpoints: [
      ["GET", "/api/claims/health", "Health check"],
      ["POST", "/api/claims", "Register a claim: {policyId, customerId, claimType, claimedAmount, description?, documents?}"],
      ["GET", "/api/claims?policyId={id}&status={status}", "List claims, optionally filtered"],
      ["GET", "/api/claims/{id}", "Get one claim with its full history"],
      ["POST", "/api/claims/{id}/documents", "Add received documents: {documents: [\"BANK_PROOF\", …]}"],
      ["POST", "/api/claims/{id}/{action}", "Workflow: review, requestInfo, approve, reject, settle. Body {note?, approvedAmount?}"],
    ],
  },
  {
    service: "Notification", language: "Rust · Axum", port: 8086, base: "/api/notifications", database: "notification_db",
    endpoints: [
      ["GET", "/api/notifications/health", "Health check"],
      ["POST", "/api/notifications", "Send a template by SMS, email, WhatsApp or push: {customerId, recipient, channels, template, variables}"],
      ["GET", "/api/notifications?customerId={id}", "List sent messages, optionally for one customer"],
      ["GET", "/api/notifications/{id}", "Get one message"],
    ],
  },
];
