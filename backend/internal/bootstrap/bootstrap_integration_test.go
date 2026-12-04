//go:build integration

package bootstrap_test

import (
	"bytes"
	"context"
	"database/sql"
	"io/fs"
	"log"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/pressly/goose/v3"

	dbfiles "github.com/Trol/Codevault/backend/db"
	"github.com/Trol/Codevault/backend/internal/bootstrap"
	"github.com/Trol/Codevault/backend/internal/testdb"
)

const seedVendors = 8

func opts() bootstrap.Options { return bootstrap.Options{WaitTimeout: 30 * time.Second, Seed: true} }

func count(t *testing.T, dsn, table string) int {
	t.Helper()
	var n int
	if err := testdb.Pool(t, dsn).QueryRow(context.Background(), "SELECT count(*) FROM "+table).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func latestMigration(t *testing.T) int64 {
	t.Helper()
	files, err := fs.Glob(dbfiles.Migrations, "*.sql")
	if err != nil || len(files) == 0 {
		t.Fatalf("list migrations: %v", err)
	}
	sort.Strings(files)
	n, err := strconv.ParseInt(strings.SplitN(files[len(files)-1], "_", 2)[0], 10, 64)
	if err != nil {
		t.Fatal(err)
	}
	return n
}

type lockedBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (l *lockedBuffer) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

func (l *lockedBuffer) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.String()
}

// captureLog redirects the standard logger until the test ends.
func captureLog(t *testing.T) *lockedBuffer {
	t.Helper()
	buf := &lockedBuffer{}
	log.SetOutput(buf)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	return buf
}

func TestRunFreshDatabaseMigratesAndSeeds(t *testing.T) {
	dsn := testdb.StartEmpty(t)
	if err := bootstrap.Run(context.Background(), dsn, opts()); err != nil {
		t.Fatal(err)
	}
	var v int64
	if err := testdb.Pool(t, dsn).QueryRow(context.Background(), "SELECT max(version_id) FROM goose_db_version").Scan(&v); err != nil {
		t.Fatal(err)
	}
	if want := latestMigration(t); v != want {
		t.Fatalf("version = %d, want %d", v, want)
	}
	if count(t, dsn, "products") == 0 {
		t.Fatal("products not seeded")
	}
}

func TestRunSeededDatabaseDoesNotReseed(t *testing.T) {
	dsn := testdb.StartEmpty(t)
	ctx := context.Background()
	if err := bootstrap.Run(ctx, dsn, opts()); err != nil {
		t.Fatal(err)
	}
	first := count(t, dsn, "categories")
	if _, err := testdb.Pool(t, dsn).Exec(ctx, "DELETE FROM categories WHERE slug = (SELECT slug FROM categories LIMIT 1)"); err != nil {
		t.Fatal(err)
	}
	if err := bootstrap.Run(ctx, dsn, opts()); err != nil {
		t.Fatal(err)
	}
	if got := count(t, dsn, "categories"); got != first-1 {
		t.Fatalf("categories = %d, want %d", got, first-1)
	}
}

func TestRunConcurrentStartsSeedOnce(t *testing.T) {
	dsn := testdb.StartEmpty(t)
	logs := captureLog(t)
	errs := make([]error, 2)
	var wg sync.WaitGroup
	for i := range errs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			errs[i] = bootstrap.Run(context.Background(), dsn, opts())
		}()
	}
	wg.Wait()
	for _, err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	if got := count(t, dsn, "vendors"); got != seedVendors {
		t.Fatalf("vendors = %d, want %d", got, seedVendors)
	}
	if n := strings.Count(logs.String(), "bootstrap: seeded"); n != 1 {
		t.Fatalf("seeded %d times, want 1; logs:\n%s", n, logs.String())
	}
}

func TestRunNewMigrationOnSeededDBKeepsData(t *testing.T) {
	dsn := testdb.StartEmpty(t)
	ctx := context.Background()
	latest := latestMigration(t)

	sqlDB, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer sqlDB.Close()
	provider, err := goose.NewProvider(goose.DialectPostgres, sqlDB, dbfiles.Migrations)
	if err != nil {
		t.Fatal(err)
	}
	// The seed targets the latest schema, so seed there, then roll the newest
	// migration back to simulate a database deployed before it existed.
	if _, err := provider.Up(ctx); err != nil {
		t.Fatal(err)
	}
	testdb.Seed(t, dsn)
	if _, err := provider.DownTo(ctx, latest-1); err != nil {
		t.Fatal(err)
	}
	if _, err := testdb.Pool(t, dsn).Exec(ctx, "DELETE FROM categories WHERE slug = (SELECT slug FROM categories LIMIT 1)"); err != nil {
		t.Fatal(err)
	}
	before := count(t, dsn, "categories")

	logs := captureLog(t)
	if err := bootstrap.Run(ctx, dsn, opts()); err != nil {
		t.Fatal(err)
	}
	var v int64
	if err := testdb.Pool(t, dsn).QueryRow(ctx, "SELECT max(version_id) FROM goose_db_version").Scan(&v); err != nil {
		t.Fatal(err)
	}
	if v != latest {
		t.Fatalf("version = %d, want %d", v, latest)
	}
	if got := count(t, dsn, "categories"); got != before {
		t.Fatalf("categories = %d, want %d (deleted row came back)", got, before)
	}
	if strings.Contains(logs.String(), "bootstrap: seeded") {
		t.Fatalf("reseeded an already seeded database:\n%s", logs.String())
	}
}

func TestRunFailsOnBadMigrationDB(t *testing.T) {
	err := bootstrap.Run(context.Background(),
		"postgres://codevault:codevault@127.0.0.1:1/codevault?sslmode=disable",
		bootstrap.Options{WaitTimeout: 2 * time.Second, Seed: true})
	if err == nil {
		t.Fatal("expected error")
	}
	if strings.Contains(err.Error(), "codevault:codevault") {
		t.Fatalf("error leaks credentials: %v", err)
	}
}

func TestMigrationAuthNullsMockOrderAccounts(t *testing.T) {
	dsn := testdb.StartEmpty(t)
	ctx := context.Background()
	sqlDB, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer sqlDB.Close()
	provider, err := goose.NewProvider(goose.DialectPostgres, sqlDB, dbfiles.Migrations)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.UpTo(ctx, 5); err != nil {
		t.Fatal(err)
	}
	pool := testdb.Pool(t, dsn)
	if _, err := pool.Exec(ctx, `INSERT INTO orders (public_id, buyer_email, account, access_token_hash, method,
		subtotal_cents, fee_cents, total_cents) VALUES ('o-legacy000000', 'a@b.c', 'test_user', '\x01', 'card', 100, 0, 100)`); err != nil {
		t.Fatal(err)
	}
	if _, err := provider.Up(ctx); err != nil {
		t.Fatalf("migrate up with legacy order: %v", err)
	}
	var valid bool
	if err := pool.QueryRow(ctx, "SELECT user_id IS NOT NULL FROM orders WHERE public_id = 'o-legacy000000'").Scan(&valid); err != nil {
		t.Fatal(err)
	}
	if valid {
		t.Fatal("legacy order kept its mock account as user_id")
	}
}
