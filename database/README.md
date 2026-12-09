# Database

One PostgreSQL 16 server holds six separate databases, one per service:

| Database | Login | Used by |
|----------|-------|---------|
| `customer_db` | `customer_svc` | Customer Service |
| `policy_db` | `policy_svc` | Policy Service |
| `premium_db` | `premium_svc` | Premium Service |
| `payment_db` | `payment_svc` | Payment Service |
| `claims_db` | `claims_svc` | Claims Service |
| `notification_db` | `notification_svc` | Notification Service |

`init/01-create-databases.sh` runs once, when the container first starts with an empty data volume.
It creates each login and its database, and removes everyone else's right to connect. For example,
`payment_svc` cannot open `customer_db`.

To re-run it (this deletes all data): `docker compose down -v`, then `docker compose up`.

Passwords are read from `.env`. The admin login (`ksys_admin`) is for maintenance only and is never
used by a service.

Each service creates its own tables on start. To move a service's database to its own server later,
change only that service's connection setting in `docker-compose.yml`.
