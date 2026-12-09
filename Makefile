.PHONY: test test-customer test-policy test-premium test-payment test-claims test-notification up status down

test: test-customer test-policy test-premium test-payment test-claims test-notification

test-customer:
	cd customer-service && mvn -q test

test-policy:
	cd policy-service && dotnet build

test-premium:
	cd premium-service && python -m pytest -q

test-payment:
	cd payment-service && go test ./...

test-claims:
	cd claims-service && npm install && npm test

test-notification:
	cd notification-service && cargo test

up:
	./start.sh

status:
	./start.sh --status

down:
	docker compose down
