//go:build integration

// Package sqli is the SQL-injection e2e suite: every database-facing input is
// fed hostile payloads through the real gRPC server against a real Postgres.
// New inputs: add an entry to inputs.
package sqli_test

import (
	"context"
	"strings"
	"testing"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	catalogv1 "github.com/Trol/Codevault/backend/gen/codevault/catalog/v1"
	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/testdb"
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
	{"GetLanding.viewer_country", func(ctx context.Context, c catalogv1.CatalogServiceClient, p string) error {
		_, err := c.GetLanding(ctx, &catalogv1.GetLandingRequest{ViewerCountry: p})
		return err
	}},
}

func TestSQLInjection(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	client := testdb.CatalogClient(t, pool)
	q := db.New(pool)

	before, err := q.CountAllTables(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, in := range inputs {
		for _, p := range payloads {
			err := in.call(ctx, client, p)
			if code := status.Code(err); code != codes.InvalidArgument && code != codes.NotFound {
				t.Errorf("%s %q: code = %v, want InvalidArgument or NotFound", in.name, p, code)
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
}
