package main

import (
	"log"
	"net/http"
	"os"
	"time"

	"github.com/ksys/payment-service/internal/payment"
)

func main() {
	addr := ":8084"
	if port := os.Getenv("PORT"); port != "" {
		addr = ":" + port
	}

	var store payment.Repository
	if url := os.Getenv("DATABASE_URL"); url != "" {
		pg, err := payment.OpenPgStore(url)
		if err != nil {
			log.Fatal(err)
		}
		store = pg
		log.Print("storage: PostgreSQL (payment_db)")
	} else {
		store = payment.NewStore()
		log.Print("storage: in-memory (set DATABASE_URL to use PostgreSQL)")
	}

	handler := payment.NewHandler(store, payment.SimulatedGateway{})

	srv := &http.Server{
		Addr:              addr,
		Handler:           handler.Routes(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
	}
	log.Printf("payment-service listening on %s", addr)
	log.Fatal(srv.ListenAndServe())
}
