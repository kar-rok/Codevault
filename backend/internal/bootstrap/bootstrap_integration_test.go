//go:build integration

package bootstrap_test

import (
	"bytes"
	"context"
	"database/sql"
	"io/fs"
	"log"
	"net/url"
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

func reseedOpts() bootstrap.Options {
	o := opts()
	o.MockReseed = true
	return o
}

func storedHash(t *testing.T, dsn string) string {
	t.Helper()
	var h string
	if err := testdb.Pool(t, dsn).QueryRow(context.Background(), "SELECT sha256 FROM seed_state").Scan(&h); err != nil {
		t.Fatalf("read seed_state: %v", err)
	}
	return h
}

func insertKeeper(t *testing.T, dsn string) {
	t.Helper()
	if _, err := testdb.Pool(t, dsn).Exec(context.Background(),
		`INSERT INTO users (id, name, email, email_verified) VALUES ('keeper', 'keeper', 'keeper@example.com', true)`); err != nil {
		t.Fatalf("insert keeper: %v", err)
	}
}

func keeperExists(t *testing.T, dsn string) bool {
	t.Helper()
	var n int
	if err := testdb.Pool(t, dsn).QueryRow(context.Background(), "SELECT count(*) FROM users WHERE id = 'keeper'").Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n == 1
}

func TestFreshSeedStoresHash(t *testing.T) {
	dsn := testdb.StartEmpty(t)
	if err := bootstrap.Run(context.Background(), dsn, opts()); err != nil {
		t.Fatal(err)
	}
	if got, want := storedHash(t, dsn), bootstrap.SeedHash(dbfiles.Seed); got != want {
		t.Fatalf("stored hash = %q, want %q", got, want)
	}
}

func TestSameSeedNoWipe(t *testing.T) {
	dsn := testdb.StartEmpty(t)
	ctx := context.Background()
	if err := bootstrap.Run(ctx, dsn, reseedOpts()); err != nil {
		t.Fatal(err)
	}
	insertKeeper(t, dsn)
	if err := bootstrap.Run(ctx, dsn, reseedOpts()); err != nil {
		t.Fatal(err)
	}
	if !keeperExists(t, dsn) {
		t.Fatal("restart with the same seed wiped a user")
	}
}

const wipeLine = "bootstrap: seed changed, wiping and re-seeding the MOCK database"

// changedSeed is the embedded seed with different bytes, as after an edit.
var changedSeed = dbfiles.Seed + "\n-- changed\n"

func TestChangedSeedRebuilds(t *testing.T) {
	dsn := testdb.StartEmpty(t)
	ctx := context.Background()
	if err := bootstrap.Run(ctx, dsn, opts()); err != nil {
		t.Fatal(err)
	}
	insertKeeper(t, dsn)
	logs := captureLog(t)
	if err := bootstrap.Run(ctx, dsn, bootstrap.WithSeedText(reseedOpts(), changedSeed)); err != nil {
		t.Fatal(err)
	}
	if keeperExists(t, dsn) {
		t.Fatal("user survived the rebuild")
	}
	if got := count(t, dsn, "vendors"); got != seedVendors {
		t.Fatalf("vendors = %d, want %d", got, seedVendors)
	}
	if got := count(t, dsn, "redeem_codes"); got != 3 {
		t.Fatalf("redeem codes from migration 0008 = %d, want 3", got)
	}
	if got, want := storedHash(t, dsn), bootstrap.SeedHash(changedSeed); got != want {
		t.Fatalf("stored hash = %q, want %q", got, want)
	}
	if n := strings.Count(logs.String(), wipeLine); n != 1 {
		t.Fatalf("wipe logged %d times, want 1; logs:\n%s", n, logs.String())
	}
}

func TestNoWipeWhenSwitchOff(t *testing.T) {
	dsn := testdb.StartEmpty(t)
	ctx := context.Background()
	if err := bootstrap.Run(ctx, dsn, opts()); err != nil {
		t.Fatal(err)
	}
	insertKeeper(t, dsn)
	if err := bootstrap.Run(ctx, dsn, bootstrap.WithSeedText(opts(), changedSeed)); err != nil {
		t.Fatal(err)
	}
	if !keeperExists(t, dsn) {
		t.Fatal("wiped with the switch off")
	}
	if got, want := storedHash(t, dsn), bootstrap.SeedHash(dbfiles.Seed); got != want {
		t.Fatalf("stored hash = %q, want the original %q", got, want)
	}
}

// asRole returns dsn with its credentials replaced by role/role.
func asRole(t *testing.T, dsn, role string) string {
	t.Helper()
	u, err := url.Parse(dsn)
	if err != nil {
		t.Fatal(err)
	}
	u.User = url.UserPassword(role, role)
	return u.String()
}

func TestReseedSkippedWithoutSchemaOwnership(t *testing.T) {
	dsn := testdb.StartEmpty(t)
	ctx := context.Background()
	// A managed-Postgres-like setup: the app role can create tables in public
	// but another role owns the schema.
	if _, err := testdb.Pool(t, dsn).Exec(ctx, `
		CREATE ROLE schema_owner NOLOGIN;
		CREATE ROLE app LOGIN PASSWORD 'app';
		ALTER SCHEMA public OWNER TO schema_owner;
		GRANT USAGE, CREATE ON SCHEMA public TO app;`); err != nil {
		t.Fatal(err)
	}
	appDSN := asRole(t, dsn, "app")
	if err := bootstrap.Run(ctx, appDSN, opts()); err != nil {
		t.Fatal(err)
	}
	insertKeeper(t, dsn)
	logs := captureLog(t)
	if err := bootstrap.Run(ctx, appDSN, bootstrap.WithSeedText(reseedOpts(), changedSeed)); err != nil {
		t.Fatalf("a missing privilege must not fail startup: %v", err)
	}
	if !keeperExists(t, dsn) {
		t.Fatal("wiped without owning schema public")
	}
	if !strings.Contains(logs.String(), "bootstrap: mock re-seed skipped: role does not own schema public") {
		t.Fatalf("no skip line; logs:\n%s", logs.String())
	}
	if strings.Contains(logs.String(), wipeLine) {
		t.Fatalf("logged a wipe it did not do; logs:\n%s", logs.String())
	}
	if got, want := storedHash(t, dsn), bootstrap.SeedHash(dbfiles.Seed); got != want {
		t.Fatalf("stored hash = %q, want the original %q", got, want)
	}
}

func TestFailedReseedKeepsOldHash(t *testing.T) {
	dsn := testdb.StartEmpty(t)
	ctx := context.Background()
	if err := bootstrap.Run(ctx, dsn, opts()); err != nil {
		t.Fatal(err)
	}
	broken := "BEGIN; INSERT INTO no_such_table VALUES (1); COMMIT;"
	if err := bootstrap.Run(ctx, dsn, bootstrap.WithSeedText(reseedOpts(), broken)); err == nil {
		t.Fatal("expected an error from a broken seed")
	}
	var n int
	if err := testdb.Pool(t, dsn).QueryRow(ctx, "SELECT count(*) FROM seed_state").Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n != 0 {
		t.Fatalf("seed_state has %d rows after a failed rebuild, want 0", n)
	}
	// The next start retries and completes the rebuild.
	if err := bootstrap.Run(ctx, dsn, reseedOpts()); err != nil {
		t.Fatal(err)
	}
	if got, want := storedHash(t, dsn), bootstrap.SeedHash(dbfiles.Seed); got != want {
		t.Fatalf("stored hash = %q, want %q", got, want)
	}
	if got := count(t, dsn, "vendors"); got != seedVendors {
		t.Fatalf("vendors = %d, want %d", got, seedVendors)
	}
}

func TestConcurrentStartsRebuildOnce(t *testing.T) {
	dsn := testdb.StartEmpty(t)
	if err := bootstrap.Run(context.Background(), dsn, opts()); err != nil {
		t.Fatal(err)
	}
	logs := captureLog(t)
	errs := make([]error, 2)
	var wg sync.WaitGroup
	for i := range errs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			errs[i] = bootstrap.Run(context.Background(), dsn, bootstrap.WithSeedText(reseedOpts(), changedSeed))
		}()
	}
	wg.Wait()
	for _, err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	if n := strings.Count(logs.String(), wipeLine); n != 1 {
		t.Fatalf("rebuilt %d times, want 1; logs:\n%s", n, logs.String())
	}
	if got := count(t, dsn, "vendors"); got != seedVendors {
		t.Fatalf("vendors = %d, want %d", got, seedVendors)
	}
}

func TestFirstDeployRebuildsOnce(t *testing.T) {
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
	// A database deployed before seed_state existed: migrated to 0013 and seeded.
	if _, err := provider.UpTo(ctx, 13); err != nil {
		t.Fatal(err)
	}
	testdb.Seed(t, dsn)
	insertKeeper(t, dsn)

	logs := captureLog(t)
	if err := bootstrap.Run(ctx, dsn, reseedOpts()); err != nil {
		t.Fatal(err)
	}
	if keeperExists(t, dsn) {
		t.Fatal("first deploy did not rebuild")
	}
	insertKeeper(t, dsn)
	if err := bootstrap.Run(ctx, dsn, reseedOpts()); err != nil {
		t.Fatal(err)
	}
	if !keeperExists(t, dsn) {
		t.Fatal("second deploy rebuilt again")
	}
	if n := strings.Count(logs.String(), wipeLine); n != 1 {
		t.Fatalf("rebuilt %d times, want 1; logs:\n%s", n, logs.String())
	}
}
