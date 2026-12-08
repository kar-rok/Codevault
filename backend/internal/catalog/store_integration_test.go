//go:build integration

package catalog_test

import (
	"context"
	"database/sql"
	"testing"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib" // goose needs database/sql
	"github.com/pressly/goose/v3"

	dbfiles "github.com/Trol/Codevault/backend/db"
	"github.com/Trol/Codevault/backend/internal/catalog"
	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/testdb"
)

func TestImageKeyMigrationClearsPlaceholders(t *testing.T) {
	ctx := context.Background()
	dsn := testdb.Start(t)
	pool := testdb.Pool(t, dsn)
	const kept = "covers/elden-ring.webp"
	if _, err := pool.Exec(ctx, `UPDATE products SET image_key = CASE WHEN slug = 'elden-ring-pc-steam-key-global' THEN $1 ELSE '/placeholder/products/x.png' END`, kept); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE categories SET image_key = '/placeholder/brands/psn.png' WHERE slug = 'psn'`); err != nil {
		t.Fatal(err)
	}

	sqlDB, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer sqlDB.Close()
	provider, err := goose.NewProvider(goose.DialectPostgres, sqlDB, dbfiles.Migrations)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.DownTo(ctx, 6); err != nil {
		t.Fatalf("down to 6: %v", err)
	}
	if _, err := provider.UpTo(ctx, 7); err != nil {
		t.Fatalf("up to 7: %v", err)
	}

	var placeholders int
	if err := pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM products WHERE image_key LIKE '/placeholder/%')
		+ (SELECT count(*) FROM categories WHERE image_key LIKE '/placeholder/%')`).Scan(&placeholders); err != nil {
		t.Fatal(err)
	}
	if placeholders != 0 {
		t.Errorf("%d placeholder paths survived the migration", placeholders)
	}
	var key string
	if err := pool.QueryRow(ctx, `SELECT image_key FROM products WHERE slug = 'elden-ring-pc-steam-key-global'`).Scan(&key); err != nil || key != kept {
		t.Errorf("real key = %q, %v; want %q kept", key, err, kept)
	}
}

func TestBrandsWithoutImages(t *testing.T) {
	pool := testdb.Pool(t, testdb.Start(t))
	brands, err := catalog.NewPGStore(db.New(pool), time.Now).Brands(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(brands) != 8 {
		t.Fatalf("brands = %d, want 8", len(brands))
	}
	if brands[0].Title != "Amazon" {
		t.Errorf("first brand = %q, want Amazon", brands[0].Title)
	}
	for i, b := range brands {
		if i > 0 && brands[i-1].Title > b.Title {
			t.Errorf("brands not in title order at %q", b.Title)
		}
		if b.ImageKey != "" {
			t.Errorf("brand %s image key = %q, want empty", b.Slug, b.ImageKey)
		}
	}
}
