FROM golang:1.22-alpine AS build
WORKDIR /src
COPY . .
# Resolves dependencies (pgx) and writes go.sum, then builds a static binary.
RUN go mod tidy && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /payment-service .

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /payment-service /payment-service
EXPOSE 8084
USER nonroot:nonroot
ENTRYPOINT ["/payment-service"]
