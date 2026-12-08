//go:build integration

package sqli_test

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/testdb"
)

const igdbTargetSlug = "hollow-knight-pc-steam-key-global"

// isNULRefusal: Postgres refuses NUL in text before running anything; that is a safe refusal.
func isNULRefusal(p string, err error) bool {
	var pgErr *pgconn.PgError
	return strings.ContainsRune(p, 0) && errors.As(err, &pgErr) && pgErr.Code == "22021"
}

func countChecked(t *testing.T, q db.DBTX) (n int) {
	t.Helper()
	if err := q.QueryRow(context.Background(), `SELECT count(*) FROM products WHERE igdb_checked_at IS NOT NULL`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// The IGDB backfill reads games by category slug and writes products by slug;
// payloads must match nothing and change nothing.
func TestIGDBQueriesTreatSlugPayloadsAsData(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	q := db.New(pool)
	before, err := q.CountAllTables(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range payloads {
		rows, err := q.ListUncheckedGames(ctx, p)
		if err != nil && !isNULRefusal(p, err) {
			t.Errorf("list %q: %v", p, err)
		}
		if len(rows) != 0 {
			t.Errorf("list %q matched %d products", p, len(rows))
		}
		n, err := q.SetProductIGDB(ctx, db.SetProductIGDBParams{
			Slug: p, ImageKey: pgtype.Text{String: "covers/x.webp", Valid: true},
		})
		if (err != nil && !isNULRefusal(p, err)) || n != 0 {
			t.Errorf("set %q: %d rows, %v", p, n, err)
		}
		n, err = q.MarkProductIGDBChecked(ctx, p)
		if (err != nil && !isNULRefusal(p, err)) || n != 0 {
			t.Errorf("mark %q: %d rows, %v", p, n, err)
		}
	}
	after, err := q.CountAllTables(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if before != after {
		t.Errorf("row counts changed: before %+v after %+v", before, after)
	}
	if n := countChecked(t, pool); n != 0 {
		t.Errorf("%d products marked checked by payload slugs", n)
	}
}

// IGDB text reaches one product as parameters: stored verbatim, nothing else touched.
func TestSetProductIGDBStoresPayloadTextVerbatim(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	q := db.New(pool)
	before, err := q.CountAllTables(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range payloads {
		if strings.ContainsRune(p, 0) {
			continue
		}
		n, err := q.SetProductIGDB(ctx, db.SetProductIGDBParams{
			Slug:        igdbTargetSlug,
			Description: pgtype.Text{String: p, Valid: true},
			Publisher:   pgtype.Text{String: p, Valid: true},
			Developers:  []string{p, "Mock Cherry"},
		})
		if err != nil || n != 1 {
			t.Fatalf("set %q: %d rows, %v", p, n, err)
		}
		var description, publisher string
		var developers []string
		err = pool.QueryRow(ctx, `SELECT description, publisher, developers FROM products WHERE slug = $1`, igdbTargetSlug).
			Scan(&description, &publisher, &developers)
		if err != nil {
			t.Fatal(err)
		}
		if description != p || publisher != p || !slices.Equal(developers, []string{p, "Mock Cherry"}) {
			t.Errorf("%q stored as %q %q %q", p, description, publisher, developers)
		}
	}
	after, err := q.CountAllTables(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if before != after {
		t.Errorf("row counts changed: before %+v after %+v", before, after)
	}
	if n := countChecked(t, pool); n != 1 {
		t.Errorf("checked products = %d, want only the target", n)
	}
}
