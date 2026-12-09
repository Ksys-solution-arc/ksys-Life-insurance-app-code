#!/usr/bin/env bash
# Starts the KSYS Life platform, waits until every service is healthy, and prints all addresses.
#
#   ./start.sh            build and start everything, then show the addresses
#   ./start.sh --status   only check what is running and show the addresses
#
set -uo pipefail
cd "$(dirname "$0")" || exit 1

CUSTOMER_PORTAL="http://localhost:8080"
STAFF_PORTAL="http://localhost:8090"
TIMEOUT_SECONDS=300

# name | health path through the gateway | direct port
SERVICES=(
  "Customer|/api/customers/health|8081"
  "Policy|/api/policies/health|8082"
  "Premium|/api/premiums/health|8083"
  "Payment|/api/payments/health|8084"
  "Claims|/api/claims/health|8085"
  "Notification|/api/notifications/health|8086"
)

if [ -t 1 ]; then
  GREEN=$'\e[32m'; RED=$'\e[31m'; YELLOW=$'\e[33m'; BOLD=$'\e[1m'; DIM=$'\e[2m'; RESET=$'\e[0m'
else
  GREEN=""; RED=""; YELLOW=""; BOLD=""; DIM=""; RESET=""
fi

is_up() {  # $1 = URL; true when it answers {"status":"UP"...}
  curl -s --max-time 3 "$1" 2>/dev/null | grep -q '"status" *: *"UP"'
}

if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  echo "${RED}Docker with Compose v2 is needed. Start Docker Desktop and try again.${RESET}"
  exit 1
fi
if ! command -v curl >/dev/null; then
  echo "${RED}curl is needed: sudo apt install curl${RESET}"
  exit 1
fi

if [ "${1:-}" != "--status" ]; then
  if [ ! -f .env ]; then
    echo "${YELLOW}No .env file: using the development password. Copy .env.example to .env to set your own.${RESET}"
  fi
  echo "${BOLD}Building and starting the platform…${RESET} (the first build takes 5–15 minutes)"
  docker compose up -d --build || { echo "${RED}docker compose up failed. See the messages above.${RESET}"; exit 1; }

  echo
  echo "Waiting for the services to report healthy (up to $((TIMEOUT_SECONDS / 60)) minutes)…"
  start=$(date +%s)
  while :; do
    pending=()
    for s in "${SERVICES[@]}"; do
      IFS='|' read -r name path _ <<<"$s"
      is_up "${CUSTOMER_PORTAL}${path}" || pending+=("$name")
    done
    [ ${#pending[@]} -eq 0 ] && break
    if [ $(( $(date +%s) - start )) -ge $TIMEOUT_SECONDS ]; then
      echo "${YELLOW}Still waiting for: ${pending[*]}. Showing the current status.${RESET}"
      break
    fi
    printf '\r  %swaiting for: %-60s%s' "$DIM" "${pending[*]}" "$RESET"
    sleep 3
  done
  printf '\r%-80s\r' ""
fi

# ---------- status ----------
echo
echo "${BOLD}KSYS Life Insurance – local platform${RESET}"
echo
printf '  %-14s %-8s %-28s %s\n' "SERVICE" "STATUS" "THROUGH GATEWAY" "DIRECT"
all_up=1
for s in "${SERVICES[@]}"; do
  IFS='|' read -r name path port <<<"$s"
  if is_up "${CUSTOMER_PORTAL}${path}"; then
    status="${GREEN}UP${RESET}    "
  else
    status="${RED}DOWN${RESET}  "
    all_up=0
  fi
  printf '  %-14s %s   %-28s %s\n' "$name" "$status" "${path%/health}" "http://localhost:${port}"
done
if docker compose exec -T postgres pg_isready -h 127.0.0.1 -q 2>/dev/null; then
  printf '  %-14s %s   %-28s %s\n' "PostgreSQL" "${GREEN}UP${RESET}    " "6 databases" "localhost:5432"
else
  printf '  %-14s %s   %-28s %s\n' "PostgreSQL" "${RED}DOWN${RESET}  " "6 databases" "localhost:5432"
  all_up=0
fi

echo
echo "${BOLD}Open in your browser${RESET}"
echo "  Customer portal   ${CUSTOMER_PORTAL}           sign in, register, my policies"
echo "  Staff portal      ${STAFF_PORTAL}           dashboard, new policy, claims, payments"
echo "  API reference     ${STAFF_PORTAL}/api.html  every endpoint, with live status"
echo "  Premium API docs  http://localhost:8083/docs"
echo
if [ $all_up -eq 1 ]; then
  echo "${GREEN}Everything is up.${RESET} Test sign-in code: 123456"
else
  echo "${YELLOW}Something is down.${RESET} See why with: docker compose logs --tail 30 <service>-service"
  echo "Service names: customer, policy, premium, payment, claims, notification (add -service), postgres, gateway"
fi
echo "Stop everything with: docker compose down"
