//go:build integration

package catalog_test

import (
	"context"
	"slices"
	"strings"
	"testing"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	catalogv1 "github.com/Trol/Codevault/backend/gen/codevault/catalog/v1"
	"github.com/Trol/Codevault/backend/internal/testdb"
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
