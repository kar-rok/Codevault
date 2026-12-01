//go:build integration

// Package sqli is the SQL-injection e2e suite: every database-facing input is
// fed hostile payloads through the real gRPC server against a real Postgres.
// It runs with and without the Redis cache. New inputs: add an entry to inputs.
package sqli_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	catalogv1 "github.com/Trol/Codevault/backend/gen/codevault/catalog/v1"
	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/testdb"
	"github.com/Trol/Codevault/backend/internal/testredis"
)

var payloads = []string{
	"' OR '1'='1",
	"' OR 1=1 --",
	"x'; DROP TABLE products; --",
	"games' --",
	"games'; DELETE FROM sales; --",
	"%' UNION SELECT slug_id FROM products --",
	"%",
	"_",
	"games’ OR ‘1’=‘1",
	"games\x00",
	"1;SELECT pg_sleep(5)",
	"$1",
	"games\\",
	strings.Repeat("a'", 200),
	"LT' OR '1'='1",
	"L'",
	// Slugs also become Redis keys in the cached service.
	"games*",
	"games\r\nFLUSHALL",
	"games:v2",
	"../games",
}

type input struct {
	name string
	call func(ctx context.Context, c catalogv1.CatalogServiceClient, payload string) error
}

var inputs = []input{
	{"ListCategoryProducts.slug", func(ctx context.Context, c catalogv1.CatalogServiceClient, p string) error {
		_, err := c.ListCategoryProducts(ctx, &catalogv1.ListCategoryProductsRequest{Slug: p, ViewerCountry: "LT"})
		return err
	}},
	{"ListCategoryProducts.viewer_country", func(ctx context.Context, c catalogv1.CatalogServiceClient, p string) error {
		_, err := c.ListCategoryProducts(ctx, &catalogv1.ListCategoryProductsRequest{Slug: "games", ViewerCountry: p})
		return err
	}},
	{"GetProduct.slug", func(ctx context.Context, c catalogv1.CatalogServiceClient, p string) error {
		_, err := c.GetProduct(ctx, &catalogv1.GetProductRequest{Slug: p, ViewerCountry: "LT"})
		return err
	}},
	{"GetProduct.viewer_country", func(ctx context.Context, c catalogv1.CatalogServiceClient, p string) error {
		_, err := c.GetProduct(ctx, &catalogv1.GetProductRequest{Slug: "minecraft-key-europe", ViewerCountry: p})
		return err
	}},
	{"ListProducts.viewer_country", func(ctx context.Context, c catalogv1.CatalogServiceClient, p string) error {
		_, err := c.ListProducts(ctx, &catalogv1.ListProductsRequest{ViewerCountry: p})
		return err
	}},
	{"GetLanding.viewer_country", func(ctx context.Context, c catalogv1.CatalogServiceClient, p string) error {
		_, err := c.GetLanding(ctx, &catalogv1.GetLandingRequest{ViewerCountry: p})
		return err
	}},
}

func TestSQLInjection(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	rdb := testredis.Start(t)
	clients := map[string]catalogv1.CatalogServiceClient{
		"plain":  testdb.CatalogClient(t, pool),
		"cached": testdb.CachedCatalogClient(t, pool, rdb, time.Now),
	}
	q := db.New(pool)

	before, err := q.CountAllTables(ctx)
	if err != nil {
		t.Fatal(err)
	}
	// Control: a valid request fills the cache, so the key check below means something.
	if _, err := clients["cached"].ListCategoryProducts(ctx, &catalogv1.ListCategoryProductsRequest{Slug: "games", ViewerCountry: "LT"}); err != nil {
		t.Fatal(err)
	}
	for name, client := range clients {
		for _, in := range inputs {
			for _, p := range payloads {
				err := in.call(ctx, client, p)
				if code := status.Code(err); code != codes.InvalidArgument && code != codes.NotFound {
					t.Errorf("%s %s %q: code = %v, want InvalidArgument or NotFound", name, in.name, p, code)
				}
			}
		}
	}
	after, err := q.CountAllTables(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if before != after {
		t.Errorf("row counts changed: before %+v after %+v", before, after)
	}
	// Only well-formed slugs may reach the cache; it must still hold data.
	time.Sleep(100 * time.Millisecond) // cache writes are asynchronous
	keys, err := rdb.Keys(ctx, "*").Result()
	if err != nil {
		t.Fatal(err)
	}
	if len(keys) == 0 {
		t.Error("cached client wrote no keys; suite did not exercise the cache")
	}
	for _, k := range keys {
		if !strings.HasPrefix(k, "catalog:v2:") || strings.ContainsAny(strings.TrimPrefix(strings.TrimPrefix(k, "catalog:v2:category:"), "catalog:v2:product:"), "*\r\n'.%/") {
			t.Errorf("unexpected redis key %q", k)
		}
	}
}
