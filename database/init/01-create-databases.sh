#!/bin/bash
# Runs once, the first time the PostgreSQL container starts with an empty data volume.
# Creates one database and one login per service. Each login owns only its own database,
# and nobody else can connect to it, so services cannot read each other's data.
set -euo pipefail

create_service_db() {
  local db="$1" user="$2" password="$3"
  echo "Creating database ${db} owned by ${user}"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
       -v db="$db" -v usr="$user" -v pw="$password" <<'SQL'
CREATE ROLE :"usr" LOGIN PASSWORD :'pw';
CREATE DATABASE :"db" OWNER :"usr";
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE :"db" TO :"usr";
SQL
  # Lock the public schema to the owner (PostgreSQL 15+ does this by default; explicit for older versions).
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$db" -v usr="$user" <<'SQL'
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT ALL ON SCHEMA public TO :"usr";
ALTER SCHEMA public OWNER TO :"usr";
SQL
}

create_service_db customer_db     customer_svc     "${CUSTOMER_DB_PASSWORD}"
create_service_db policy_db       policy_svc       "${POLICY_DB_PASSWORD}"
create_service_db premium_db      premium_svc      "${PREMIUM_DB_PASSWORD}"
create_service_db payment_db      payment_svc      "${PAYMENT_DB_PASSWORD}"
create_service_db claims_db       claims_svc       "${CLAIMS_DB_PASSWORD}"
create_service_db notification_db notification_svc "${NOTIFICATION_DB_PASSWORD}"
