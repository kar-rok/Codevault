//go:build integration

package catalog_test

import (
	"context"
	"slices"
	"strings"
	"testing"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/proto"

	catalogv1 "github.com/Trol/Codevault/backend/gen/codevault/catalog/v1"
	"github.com/Trol/Codevault/backend/internal/testdb"
	"github.com/Trol/Codevault/backend/internal/testredis"
)

func TestCatalogService(t *testing.T) {
	ctx := context.Background()
	client := testdb.CatalogClient(t, testdb.Pool(t, testdb.Start(t)))

	t.Run("landing rows in order", func(t *testing.T) {
		resp, err := client.GetLanding(ctx, &catalogv1.GetLandingRequest{ViewerCountry: "LT"})
		if err != nil {
			t.Fatal(err)
		}
		var keys []string
		for _, r := range resp.GetRows() {
			keys = append(keys, r.GetKey())
			if len(r.GetProducts()) < 10 {
				t.Errorf("row %s has %d products, want >= 10", r.GetKey(), len(r.GetProducts()))
			}
		}
		want := []string{"recommended", "top-games", "best-selling-gift-cards", "upcoming"}
		if !slices.Equal(keys, want) {
			t.Errorf("row keys = %v, want %v", keys, want)
		}
		// Seed positions are gapped (10, 20, ...); row follows them.
		var rec []string
		for _, p := range resp.GetRows()[0].GetProducts() {
			rec = append(rec, p.GetSlugId())
		}
		wantRec := []string{"29326ml64l", "g2tjf8cz2k", "a7edcmpb3u", "2m7os5af3r", "09fquo6sbe", "gzgsyebann", "8xemm4qla4", "8clorw876k", "zof0yi23ma", "y96v3unghn", "ivwf4e0b5a", "yyaeffhq0v"}
		if !slices.Equal(rec, wantRec) {
			t.Errorf("recommended order = %v, want %v", rec, wantRec)
		}
		if len(resp.GetBrands()) == 0 {
			t.Fatal("no brands")
		}
		if !slices.IsSortedFunc(resp.GetBrands(), func(a, b *catalogv1.Brand) int { return strings.Compare(a.GetTitle(), b.GetTitle()) }) {
			t.Error("brands not sorted by title")
		}
	})

	t.Run("category products sorted and priced", func(t *testing.T) {
		resp, err := client.ListCategoryProducts(ctx, &catalogv1.ListCategoryProductsRequest{Slug: "games", ViewerCountry: "LT"})
		if err != nil {
			t.Fatal(err)
		}
		if resp.GetCategory().GetTitle() != "Games" {
			t.Errorf("title = %q", resp.GetCategory().GetTitle())
		}
		products := resp.GetProducts()
		if len(products) != 30 {
			t.Errorf("got %d products, want 30", len(products))
		}
		seen := map[string]bool{}
		for i, p := range products {
			if seen[p.GetSlugId()] {
				t.Errorf("duplicate %s", p.GetSlugId())
			}
			seen[p.GetSlugId()] = true
			if i > 0 && products[i-1].GetName() > p.GetName() {
				t.Errorf("not sorted at %d", i)
			}
		}
		// Elden Ring: PixelVault, 999 cents, 15% seller sale → 849 (849.15).
		elden := find(products, "Elden Ring")
		if elden.GetOriginalCents() != 999 || elden.GetFinalCents() != 849 || elden.GetDiscountPercent() != 15 {
			t.Errorf("Elden Ring price = %d/%d/%d", elden.GetOriginalCents(), elden.GetFinalCents(), elden.GetDiscountPercent())
		}
		if elden.GetRegionLabel() != "GLOBAL" || !elden.GetCompatible() {
			t.Errorf("Elden Ring region = %q compatible=%v", elden.GetRegionLabel(), elden.GetCompatible())
		}
		// Cyberpunk: KeyHarbor, Europe-only, amount_off 300 item sale; expired 90% ignored.
		cp := find(products, "Cyberpunk 2077")
		if cp.GetFinalCents() != cp.GetOriginalCents()-300 || cp.GetRegionLabel() != "Europe" {
			t.Errorf("Cyberpunk = %d/%d %q", cp.GetOriginalCents(), cp.GetFinalCents(), cp.GetRegionLabel())
		}
		// Viewer outside Europe is incompatible.
		us, err := client.ListCategoryProducts(ctx, &catalogv1.ListCategoryProductsRequest{Slug: "games", ViewerCountry: "US"})
		if err != nil {
			t.Fatal(err)
		}
		if find(us.GetProducts(), "Cyberpunk 2077").GetCompatible() {
			t.Error("Cyberpunk compatible for US")
		}
	})

	t.Run("product in several categories listed once per category", func(t *testing.T) {
		resp, err := client.ListCategoryProducts(ctx, &catalogv1.ListCategoryProductsRequest{Slug: "cheap-games", ViewerCountry: "LT"})
		if err != nil {
			t.Fatal(err)
		}
		if len(resp.GetProducts()) != 8 {
			t.Errorf("cheap-games has %d products, want 8", len(resp.GetProducts()))
		}
		seen := map[string]bool{}
		for _, p := range resp.GetProducts() {
			if seen[p.GetSlugId()] {
				t.Errorf("duplicate product %s", p.GetSlugId())
			}
			seen[p.GetSlugId()] = true
		}
	})

	t.Run("empty category", func(t *testing.T) {
		resp, err := client.ListCategoryProducts(ctx, &catalogv1.ListCategoryProductsRequest{Slug: "empty-test-category", ViewerCountry: "LT"})
		if err != nil {
			t.Fatal(err)
		}
		if len(resp.GetProducts()) != 0 {
			t.Errorf("got %d products", len(resp.GetProducts()))
		}
	})

	t.Run("unknown category", func(t *testing.T) {
		_, err := client.ListCategoryProducts(ctx, &catalogv1.ListCategoryProductsRequest{Slug: "no-such-category", ViewerCountry: "LT"})
		if status.Code(err) != codes.NotFound {
			t.Errorf("code = %v, want NotFound", status.Code(err))
		}
	})

	t.Run("invalid input", func(t *testing.T) {
		cases := []*catalogv1.ListCategoryProductsRequest{
			{Slug: "Steam", ViewerCountry: "LT"},
			{Slug: "steam-", ViewerCountry: "LT"},
			{Slug: "steam--cards", ViewerCountry: "LT"},
			{Slug: strings.Repeat("a", 65), ViewerCountry: "LT"},
			{Slug: "", ViewerCountry: "LT"},
			{Slug: "games", ViewerCountry: "lt"},
			{Slug: "games", ViewerCountry: ""},
		}
		for _, req := range cases {
			if _, err := client.ListCategoryProducts(ctx, req); status.Code(err) != codes.InvalidArgument {
				t.Errorf("%q/%q: code = %v, want InvalidArgument", req.GetSlug(), req.GetViewerCountry(), status.Code(err))
			}
		}
	})
}

func find(products []*catalogv1.Product, name string) *catalogv1.Product {
	for _, p := range products {
		if p.GetName() == name {
			return p
		}
	}
	return nil
}

// TestSaleWindow inserts its own sale, so it gets its own database.
func TestSaleWindow(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	base := time.Now()
	now := base
	client := testdb.CatalogClientAt(t, pool, func() time.Time { return now })

	list := func() []*catalogv1.Product {
		t.Helper()
		resp, err := client.ListCategoryProducts(ctx, &catalogv1.ListCategoryProductsRequest{Slug: "games", ViewerCountry: "LT"})
		if err != nil {
			t.Fatal(err)
		}
		return resp.GetProducts()
	}
	var target *catalogv1.Product
	for _, p := range list() {
		if p.GetDiscountPercent() == 0 {
			target = p
			break
		}
	}
	if target == nil {
		t.Fatal("no undiscounted product in games")
	}
	_, err := pool.Exec(ctx, `
		WITH s AS (
			INSERT INTO sales (kind, discount_kind, discount_value, starts_at, ends_at)
			VALUES ('global', 'percent', 50, $2, $3) RETURNING _id)
		INSERT INTO sale_products (sale_id, product_id)
		SELECT s._id, p._id FROM s, products p WHERE p.slug_id = $1`,
		target.GetSlugId(), base.Add(time.Hour), base.Add(2*time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	discount := func() int32 {
		for _, p := range list() {
			if p.GetSlugId() == target.GetSlugId() {
				return p.GetDiscountPercent()
			}
		}
		t.Fatal("target vanished")
		return 0
	}
	if d := discount(); d != 0 {
		t.Errorf("before start: discount %d, want 0", d)
	}
	now = base.Add(90 * time.Minute)
	if d := discount(); d != 50 {
		t.Errorf("during sale: discount %d, want 50", d)
	}
	now = base.Add(3 * time.Hour)
	if d := discount(); d != 0 {
		t.Errorf("after end: discount %d, want 0", d)
	}
}

func TestCatalogServiceCached(t *testing.T) {
	ctx := context.Background()
	dsn := testdb.Start(t)
	rdb := testredis.Start(t)
	base := time.Now()
	now := base
	clock := func() time.Time { return now }
	plain := testdb.CatalogClientAt(t, testdb.Pool(t, dsn), clock)
	cachedPool := testdb.Pool(t, dsn)
	cached := testdb.CachedCatalogClient(t, cachedPool, rdb, clock)

	landing := &catalogv1.GetLandingRequest{ViewerCountry: "LT"}
	games := &catalogv1.ListCategoryProductsRequest{Slug: "games", ViewerCountry: "LT"}

	// Sale on one games product, live at base only.
	first, err := plain.ListCategoryProducts(ctx, games)
	if err != nil {
		t.Fatal(err)
	}
	var target string
	for _, p := range first.GetProducts() {
		if p.GetDiscountPercent() == 0 {
			target = p.GetSlugId()
			break
		}
	}
	if _, err := cachedPool.Exec(ctx, `
		WITH s AS (
			INSERT INTO sales (kind, discount_kind, discount_value, starts_at, ends_at)
			VALUES ('global', 'percent', 50, $2, $3) RETURNING _id)
		INSERT INTO sale_products (sale_id, product_id)
		SELECT s._id, p._id FROM s, products p WHERE p.slug_id = $1`,
		target, base.Add(-time.Hour), base.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}

	t.Run("same responses with and without cache", func(t *testing.T) {
		for range 2 { // second pass is served from the cache
			pl, err := plain.GetLanding(ctx, landing)
			if err != nil {
				t.Fatal(err)
			}
			cl, err := cached.GetLanding(ctx, landing)
			if err != nil {
				t.Fatal(err)
			}
			if !proto.Equal(pl, cl) {
				t.Error("landing differs")
			}
			pg, err := plain.ListCategoryProducts(ctx, games)
			if err != nil {
				t.Fatal(err)
			}
			cg, err := cached.ListCategoryProducts(ctx, games)
			if err != nil {
				t.Fatal(err)
			}
			if !proto.Equal(pg, cg) {
				t.Error("games differs")
			}
			waitKey(t, rdb, "catalog:v1:category:games")
			waitKey(t, rdb, "catalog:v1:landing-items")
		}
	})

	t.Run("warm cache serves without postgres", func(t *testing.T) {
		for _, k := range []string{"landing-items", "brands", "sales", "regions", "category:games"} {
			waitKey(t, rdb, "catalog:v1:"+k)
		}
		cachedPool.Close()
		if _, err := cached.GetLanding(ctx, landing); err != nil {
			t.Errorf("landing: %v", err)
		}
		resp, err := cached.ListCategoryProducts(ctx, games)
		if err != nil {
			t.Fatalf("games: %v", err)
		}
		if find := discountOf(resp.GetProducts(), target); find != 50 {
			t.Errorf("discount during sale = %d, want 50", find)
		}
		now = base.Add(2 * time.Hour)
		resp, err = cached.ListCategoryProducts(ctx, games)
		if err != nil {
			t.Fatalf("games: %v", err)
		}
		if d := discountOf(resp.GetProducts(), target); d != 0 {
			t.Errorf("discount after end = %d, want 0", d)
		}
	})
}

func discountOf(products []*catalogv1.Product, slugID string) int32 {
	for _, p := range products {
		if p.GetSlugId() == slugID {
			return p.GetDiscountPercent()
		}
	}
	return -1
}
