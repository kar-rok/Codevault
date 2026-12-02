// Package bootstrap brings a database to the current schema on startup and
// seeds it the first time.
package bootstrap

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib" // registers the "pgx" database/sql driver
	"github.com/pressly/goose/v3"

	dbfiles "github.com/Trol/Codevault/backend/db"
)

// advisoryLockKey serialises migrate+seed across concurrently starting replicas.
const advisoryLockKey int64 = 0x436f6465566c74 // "CodeVlt"

// Options configures Run.
type Options struct {
	// WaitTimeout bounds how long Run waits for the database to accept connections.
	WaitTimeout time.Duration
	// Seed loads the mock seed when the database had no migrations applied.
	Seed bool
}

// WaitForDB pings dsn once a second until it answers or timeout passes.
func WaitForDB(ctx context.Context, dsn string, timeout time.Duration) error {
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		return fmt.Errorf("open database: %w", err)
	}
	defer db.Close()
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	for {
		pingCtx, pingCancel := context.WithTimeout(ctx, 2*time.Second)
		err := db.PingContext(pingCtx)
		pingCancel()
		if err == nil {
			return nil
		}
		select {
		case <-ctx.Done():
			return fmt.Errorf("database not reachable within %s: %w", timeout, err)
		case <-time.After(time.Second):
		}
	}
}

// Run waits for the database, then migrates it and, if it was unmigrated
// before and opts.Seed is set, loads the seed, all under one advisory lock.
func Run(ctx context.Context, dsn string, opts Options) error {
	if err := WaitForDB(ctx, dsn, opts.WaitTimeout); err != nil {
		return err
	}
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		return fmt.Errorf("open database: %w", err)
	}
	defer db.Close()

	conn, err := db.Conn(ctx)
	if err != nil {
		return fmt.Errorf("acquire connection: %w", err)
	}
	defer conn.Close()
	if _, err := conn.ExecContext(ctx, "SELECT pg_advisory_lock($1)", advisoryLockKey); err != nil {
		return fmt.Errorf("advisory lock: %w", err)
	}
	defer func() {
		_, _ = conn.ExecContext(context.WithoutCancel(ctx), "SELECT pg_advisory_unlock($1)", advisoryLockKey)
	}()

	// goose runs on the pool; the session lock held on conn serialises it.
	provider, err := goose.NewProvider(goose.DialectPostgres, db, dbfiles.Migrations)
	if err != nil {
		return fmt.Errorf("goose provider: %w", err)
	}
	before, err := provider.GetDBVersion(ctx)
	if err != nil {
		return fmt.Errorf("read schema version: %w", err)
	}
	if _, err := provider.Up(ctx); err != nil {
		return fmt.Errorf("migrate: %w", err)
	}
	after, err := provider.GetDBVersion(ctx)
	if err != nil {
		return fmt.Errorf("read schema version: %w", err)
	}
	log.Printf("bootstrap: migrated v%d→v%d", before, after)

	if before == 0 && opts.Seed {
		if _, err := conn.ExecContext(ctx, dbfiles.Seed); err != nil {
			return fmt.Errorf("seed: %w", err)
		}
		log.Printf("bootstrap: seeded")
	}
	return nil
}
