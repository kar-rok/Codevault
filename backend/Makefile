-include .env
export

APP_ENV ?= development
DATABASE_URL ?= postgres://codevault:codevault@localhost:5432/codevault?sslmode=disable
REDIS_URL ?= redis://localhost:6379/0
MIGRATIONS := db/migrations
GOOSE := goose -dir $(MIGRATIONS) postgres "$(DATABASE_URL)"

.PHONY: dev docker-build run db-up db-migrate db-seed db-reset sqlc assets-up

# Start Postgres and Redis, apply migrations, then run the gRPC server.
dev: db-up db-migrate run

run:
	go run ./cmd/server

db-up:
	docker compose -f ../docker-compose.yml up -d --wait postgres redis

# MinIO stands in for R2 in dev: API on :9100, console on :9101.
assets-up:
	docker compose -f ../docker-compose.yml up -d --wait minio
	docker compose -f ../docker-compose.yml run --rm minio-init

db-migrate:
	$(GOOSE) up

# psql/redis-cli run inside the containers so no local clients are needed.
# Flushing Redis drops cached catalog rows from the old seed.
db-seed:
	docker compose -f ../docker-compose.yml exec -T postgres psql -v ON_ERROR_STOP=1 -U codevault -d codevault < db/seed/seed.sql
	docker compose -f ../docker-compose.yml exec -T redis redis-cli FLUSHDB

db-reset:
	$(GOOSE) up
	$(GOOSE) reset
	$(GOOSE) up
	$(MAKE) db-seed

sqlc:
	sqlc generate

docker-build:
	docker build -t codevault-backend .
