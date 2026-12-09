# Customer Service – Java 21 · Spring Boot 3

Owns customer master data and KYC status.

## Run

```bash
mvn spring-boot:run        # http://localhost:8081
mvn test
```

## Storage

Data is stored in PostgreSQL database `customer_db` when `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD` is set; Docker Compose sets it. Without them it uses an in-memory H2 database in PostgreSQL mode, which is also what `mvn test` uses. The schema is in `src/main/resources/schema.sql`.

## Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/health` | Health check |
| POST | `/api/customers` | Onboard a customer (KYC starts as `PENDING`) |
| GET | `/api/customers` | List customers |
| GET | `/api/customers/{id}` | Get one customer |
| PUT | `/api/customers/{id}` | Update details |
| PATCH | `/api/customers/{id}/kyc` | Set KYC: `{"status":"VERIFIED"}` |
| DELETE | `/api/customers/{id}` | Remove a customer |

Validation: Indian mobile number (10 digits, starts 6–9), PAN format `ABCDE1234F`, a past date
of birth, and one customer per PAN.

## Example

```bash
curl -X POST localhost:8081/api/customers -H 'Content-Type: application/json' -d '{
  "firstName":"Asha","lastName":"Rao","dateOfBirth":"1990-04-12",
  "email":"asha@example.com","phone":"9876543210","panNumber":"ABCDE1234F","address":"Bengaluru"}'
```

## Code layout

```
src/main/java/com/ksys/customer/
├── CustomerServiceApplication.java
├── controller/   REST controller and error handler
├── model/        Customer, CustomerRequest, KycStatus
└── service/      Business logic and the in-memory store
```

## Java conventions for this service

- Records for immutable models; Bean Validation annotations on request types.
- Controllers stay thin; logic lives in `service/`.
- Errors are thrown as standard exceptions and mapped once in `ApiExceptionHandler`.
