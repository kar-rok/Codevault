// Package bootstrap brings a database to the current schema on startup and
// seeds it the first time.
package bootstrap

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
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
	// MockReseed rebuilds the mock database when the embedded seed differs
	// from the one it was seeded with. Mock data only: see rebuildMockDatabase.
	MockReseed bool

	// seedText replaces the embedded seed.sql in tests.
	seedText string
}

func (o Options) seed() string {
	if o.seedText != "" {
		return o.seedText
	}
	return dbfiles.Seed
}

// seedHash is the lowercase hex SHA-256 of the exact seed bytes.
func seedHash(seed string) string {
	sum := sha256.Sum256([]byte(seed))
	return hex.EncodeToString(sum[:])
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

// Run waits for the database, then migrates it, all under one advisory lock.
// A database that was unmigrated before is seeded when opts.Seed is set; any
// other is rebuilt when opts.MockReseed is set and the seed has changed.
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

	before, err := migrate(ctx, db)
	if err != nil {
		return err
	}
	switch {
	case before == 0:
		if opts.Seed {
			return loadSeed(ctx, conn, opts.seed())
		}
	case opts.MockReseed:
		return reseedIfChanged(ctx, db, conn, opts.seed())
	}
	return nil
}

// migrate applies pending migrations and returns the version before them.
// goose runs on the pool; the session lock held on conn serialises it. Each
// call builds a new provider because goose checks for its version table only
// once per provider, and a rebuild drops that table.
func migrate(ctx context.Context, db *sql.DB) (int64, error) {
	provider, err := goose.NewProvider(goose.DialectPostgres, db, dbfiles.Migrations)
	if err != nil {
		return 0, fmt.Errorf("goose provider: %w", err)
	}
	before, err := provider.GetDBVersion(ctx)
	if err != nil {
		return 0, fmt.Errorf("read schema version: %w", err)
	}
	if _, err := provider.Up(ctx); err != nil {
		return 0, fmt.Errorf("migrate: %w", err)
	}
	after, err := provider.GetDBVersion(ctx)
	if err != nil {
		return 0, fmt.Errorf("read schema version: %w", err)
	}
	log.Printf("bootstrap: migrated v%d→v%d", before, after)
	return before, nil
}

// loadSeed loads the seed and records its hash. The hash is written last, so
// a failed seed leaves no new hash behind and the next start retries.
func loadSeed(ctx context.Context, conn *sql.Conn, seed string) error {
	if _, err := conn.ExecContext(ctx, seed); err != nil {
		return fmt.Errorf("seed: %w", err)
	}
	if _, err := conn.ExecContext(ctx, `INSERT INTO seed_state (sha256) VALUES ($1)
		ON CONFLICT (id) DO UPDATE SET sha256 = EXCLUDED.sha256, seeded_at = now()`, seedHash(seed)); err != nil {
		return fmt.Errorf("record seed hash: %w", err)
	}
	log.Printf("bootstrap: seeded")
	return nil
}

// reseedIfChanged rebuilds the mock database when seed differs from the one
// it was seeded with. Without ownership of schema public it logs and leaves
// the data alone: a missing privilege must never stop the server starting.
func reseedIfChanged(ctx context.Context, db *sql.DB, conn *sql.Conn, seed string) error {
	stored, err := storedSeedHash(ctx, conn)
	if err != nil {
		return err
	}
	if stored == seedHash(seed) {
		return nil
	}
	owns, err := ownsPublicSchema(ctx, conn)
	if err != nil {
		return err
	}
	if !owns {
		log.Print("bootstrap: mock re-seed skipped: role does not own schema public")
		return nil
	}
	return rebuildMockDatabase(ctx, db, conn, seed)
}

// storedSeedHash returns the hash of the seed the database was built from,
// or "" if it has none (seeded before migration 0014, or a failed rebuild).
func storedSeedHash(ctx context.Context, conn *sql.Conn) (string, error) {
	var hash string
	err := conn.QueryRowContext(ctx, "SELECT sha256 FROM seed_state WHERE id").Scan(&hash)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", fmt.Errorf("read seed hash: %w", err)
	}
	return hash, nil
}

// ownsPublicSchema reports whether the current role may drop schema public.
// From Postgres 15 the schema belongs to pg_database_owner, so this checks
// the privileges of the owning role (membership, or superuser) rather than
// comparing names.
func ownsPublicSchema(ctx context.Context, conn *sql.Conn) (bool, error) {
	var owns bool
	err := conn.QueryRowContext(ctx,
		"SELECT pg_has_role(current_user, nspowner, 'USAGE') FROM pg_namespace WHERE nspname = 'public'").Scan(&owns)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("check schema ownership: %w", err)
	}
	return owns, nil
}

// rebuildMockDatabase drops every table, migrates from zero and loads seed.
//
// MOCK ENVIRONMENT ONLY. Codevault's "prod" is a demo on mock data with no
// real customers, money or keys, and wiping it on deploy is acceptable only
// because of that. It deletes every account, session, order, wallet entry and
// cart. A real production database must never be dropped or re-seeded
// automatically: anyone reusing this code for a real shop removes this first.
//
// Any failure after the drop returns an error so the server does not start
// half-built; no hash is stored until the seed is in, so the next start
// retries.
func rebuildMockDatabase(ctx context.Context, db *sql.DB, conn *sql.Conn, seed string) error {
	log.Print("bootstrap: seed changed, wiping and re-seeding the MOCK database (never do this to a real production database)")
	if _, err := conn.ExecContext(ctx, "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"); err != nil {
		return fmt.Errorf("drop schema: %w", err)
	}
	if _, err := migrate(ctx, db); err != nil {
		return err
	}
	return loadSeed(ctx, conn, seed)
}
