-include .env
export

APP_ENV ?= development
DATABASE_URL ?= postgres://codevault:codevault@localhost:5432/codevault?sslmode=disable
MIGRATIONS := db/migrations
GOOSE := goose -dir $(MIGRATIONS) postgres "$(DATABASE_URL)"

.PHONY: dev run db-up db-migrate db-seed db-reset sqlc

# Start Postgres, apply migrations, then run the gRPC server.
dev: db-up db-migrate run

run:
	go run ./cmd/server

db-up:
	docker compose -f ../docker-compose.yml up -d --wait postgres

db-migrate:
	$(GOOSE) up

# psql runs inside the container so no local client is needed.
db-seed:
	docker compose -f ../docker-compose.yml exec -T postgres psql -v ON_ERROR_STOP=1 -U codevault -d codevault < db/seed/seed.sql

db-reset:
	$(GOOSE) up
	$(GOOSE) reset
	$(GOOSE) up
	$(MAKE) db-seed

sqlc:
	sqlc generate
