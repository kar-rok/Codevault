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
			rec = append(rec, p.GetSlug())
		}
		wantRec := []string{"elden-ring-pc-steam-key-global", "cyberpunk-2077-pc-steam-key-europe", "hollow-knight-pc-steam-key-global", "stardew-valley-pc-steam-key-baltics", "red-dead-redemption-2-pc-steam-key-global", "the-witcher-3-pc-steam-key-north-america", "steam-gift-card-10-eur-pc-steam-key-global", "steam-gift-card-20-eur-pc-steam-key-europe", "steam-gift-card-50-eur-pc-steam-key-global", "psn-card-20-eur-psn-key-europe", "sekiro-pc-steam-key-europe", "doom-eternal-pc-steam-key-global"}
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
			if seen[p.GetSlug()] {
				t.Errorf("duplicate %s", p.GetSlug())
			}
			seen[p.GetSlug()] = true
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
			if seen[p.GetSlug()] {
				t.Errorf("duplicate product %s", p.GetSlug())
			}
			seen[p.GetSlug()] = true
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

	t.Run("card price is cheapest offer", func(t *testing.T) {
		resp, err := client.ListCategoryProducts(ctx, &catalogv1.ListCategoryProductsRequest{Slug: "games", ViewerCountry: "LT"})
		if err != nil {
			t.Fatal(err)
		}
		mc := find(resp.GetProducts(), "Minecraft") // offers 5502 .. 8913
		if mc == nil {
			t.Fatal("Minecraft missing")
		}
		if mc.GetOriginalCents() != 5502 || mc.GetFinalCents() != 5502 {
			t.Errorf("Minecraft price = %d/%d, want 5502/5502", mc.GetOriginalCents(), mc.GetFinalCents())
		}
	})

	t.Run("product without offers is hidden", func(t *testing.T) {
		resp, err := client.ListCategoryProducts(ctx, &catalogv1.ListCategoryProductsRequest{Slug: "empty-test-category", ViewerCountry: "LT"})
		if err != nil {
			t.Fatal(err)
		}
		if n := len(resp.GetProducts()); n != 0 {
			t.Errorf("got %d products, want 0 (offerless product hidden)", n)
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
		SELECT s._id, p._id FROM s, products p WHERE p.slug = $1`,
		target.GetSlug(), base.Add(time.Hour), base.Add(2*time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	discount := func() int32 {
		for _, p := range list() {
			if p.GetSlug() == target.GetSlug() {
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
	all := &catalogv1.ListProductsRequest{ViewerCountry: "LT"}

	// Sale on one games product, live at base only.
	first, err := plain.ListCategoryProducts(ctx, games)
	if err != nil {
		t.Fatal(err)
	}
	var target string
	for _, p := range first.GetProducts() {
		if p.GetDiscountPercent() == 0 {
			target = p.GetSlug()
			break
		}
	}
	if _, err := cachedPool.Exec(ctx, `
		WITH s AS (
			INSERT INTO sales (kind, discount_kind, discount_value, starts_at, ends_at)
			VALUES ('global', 'percent', 50, $2, $3) RETURNING _id)
		INSERT INTO sale_products (sale_id, product_id)
		SELECT s._id, p._id FROM s, products p WHERE p.slug = $1`,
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
			pa, err := plain.ListProducts(ctx, all)
			if err != nil {
				t.Fatal(err)
			}
			ca, err := cached.ListProducts(ctx, all)
			if err != nil {
				t.Fatal(err)
			}
			if !proto.Equal(pa, ca) {
				t.Error("all products differs")
			}
			waitKey(t, rdb, "catalog:v2:category:games")
			waitKey(t, rdb, "catalog:v2:landing-items")
			waitKey(t, rdb, "catalog:v2:all-products")
		}
	})

	t.Run("product page same with and without cache", func(t *testing.T) {
		// Elden Ring has min_specs (jsonb), the riskiest field to round-trip.
		for _, slug := range []string{"minecraft-key-europe", "elden-ring-pc-steam-key-global"} {
			req := &catalogv1.GetProductRequest{Slug: slug, ViewerCountry: "LT"}
			for range 2 {
				pl, err := plain.GetProduct(ctx, req)
				if err != nil {
					t.Fatal(err)
				}
				cl, err := cached.GetProduct(ctx, req)
				if err != nil {
					t.Fatal(err)
				}
				if !proto.Equal(pl, cl) {
					t.Errorf("product differs:\n%v\n%v", pl, cl)
				}
				if cl.GetProduct().GetMinSpecs() == nil && slug != "minecraft-key-europe" {
					t.Errorf("%s: min specs lost through cache", slug)
				}
				waitKey(t, rdb, "catalog:v2:product:"+slug)
			}
		}
	})

	t.Run("warm cache serves without postgres", func(t *testing.T) {
		for _, k := range []string{"landing-items", "brands", "sales", "regions", "category:games"} {
			waitKey(t, rdb, "catalog:v2:"+k)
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
		if p.GetSlug() == slugID {
			return p.GetDiscountPercent()
		}
	}
	return -1
}

func TestGetProduct(t *testing.T) {
	ctx := context.Background()
	client := testdb.CatalogClient(t, testdb.Pool(t, testdb.Start(t)))
	get := func(slug string) (*catalogv1.GetProductResponse, error) {
		return client.GetProduct(ctx, &catalogv1.GetProductRequest{Slug: slug, ViewerCountry: "LT"})
	}
	sellers := func(offers []*catalogv1.Offer) []string {
		out := []string{}
		for _, o := range offers {
			out = append(out, o.GetSellerName())
		}
		return out
	}

	t.Run("ranked offers", func(t *testing.T) {
		resp, err := get("minecraft-key-europe")
		if err != nil {
			t.Fatal(err)
		}
		// Verified + low refund by rating; KeyHarbor (3%), BytePort (6.7%) and
		// QuestKeys (no purchases) are not low refund.
		if got, want := sellers(resp.GetRecommended()), []string{"PixelVault", "NovaCodes", "LootDock"}; !slices.Equal(got, want) {
			t.Errorf("recommended = %v, want %v", got, want)
		}
		if got, want := sellers(resp.GetOthers()), []string{"KeyHarbor", "ArcadeLane", "GameNest", "BytePort", "QuestKeys"}; !slices.Equal(got, want) {
			t.Errorf("others = %v, want %v", got, want)
		}
		pv := resp.GetRecommended()[0] // PixelVault 15% seller sale
		if pv.GetOriginalCents() != 6987 || pv.GetFinalCents() != 5939 || !pv.GetSellerVerified() || pv.GetSellerRating() != 9.8 {
			t.Errorf("PixelVault offer = %+v", pv)
		}
		card := resp.GetProduct().GetCard()
		if card.GetSlug() != "minecraft-key-europe" || card.GetFinalCents() != 5502 {
			t.Errorf("card = %+v", card)
		}
		if resp.GetProduct().GetMinSpecs() != nil {
			t.Error("Minecraft (other platform) should have no min specs")
		}
		if got := resp.GetProduct().GetSupportedCountries(); len(got) == 0 || !slices.Contains(got, "DE") {
			t.Errorf("supported countries = %v, want Europe list incl. DE", got)
		}
	})

	t.Run("details", func(t *testing.T) {
		resp, err := get("elden-ring-pc-steam-key-global")
		if err != nil {
			t.Fatal(err)
		}
		d := resp.GetProduct()
		if d.GetDescription() == "" || len(d.GetLanguages()) == 0 || len(d.GetDevelopers()) == 0 || d.GetPublisher() == "" {
			t.Errorf("details missing: %+v", d)
		}
		if len(d.GetSupportedCountries()) != 0 {
			t.Errorf("global product supported countries = %v, want empty", d.GetSupportedCountries())
		}
		if len(d.GetReleaseDate()) != len("2006-01-02") {
			t.Errorf("release date = %q", d.GetReleaseDate())
		}
		if d.GetMinSpecs().GetOs() == "" || d.GetMinSpecs().GetRam() == "" {
			t.Errorf("min specs = %+v", d.GetMinSpecs())
		}
	})

	t.Run("offerless product has empty lists", func(t *testing.T) {
		resp, err := get("offerless-test-game-pc-steam-key-global")
		if err != nil {
			t.Fatal(err)
		}
		if len(resp.GetRecommended())+len(resp.GetOthers()) != 0 {
			t.Error("want no offers")
		}
		if resp.GetProduct().GetReleaseDate() != "" || resp.GetProduct().GetPublisher() != "" {
			t.Error("unknown details should be empty")
		}
	})

	t.Run("unknown and invalid", func(t *testing.T) {
		if _, err := get("no-such-product"); status.Code(err) != codes.NotFound {
			t.Errorf("unknown: %v, want NotFound", status.Code(err))
		}
		for _, slug := range []string{"", "Elden", "a--b", strings.Repeat("a", 129)} {
			if _, err := get(slug); status.Code(err) != codes.InvalidArgument {
				t.Errorf("%q: %v, want InvalidArgument", slug, status.Code(err))
			}
		}
	})
}

func TestListProducts(t *testing.T) {
	ctx := context.Background()
	client := testdb.CatalogClient(t, testdb.Pool(t, testdb.Start(t)))

	resp, err := client.ListProducts(ctx, &catalogv1.ListProductsRequest{ViewerCountry: "LT"})
	if err != nil {
		t.Fatal(err)
	}
	all := resp.GetProducts()
	if len(all) < 40 {
		t.Fatalf("got %d products, want >= 40", len(all))
	}
	if !slices.IsSortedFunc(all, func(a, b *catalogv1.Product) int { return strings.Compare(a.GetName(), b.GetName()) }) {
		t.Error("products not sorted by name")
	}
	bySlug := map[string]*catalogv1.Product{}
	for _, p := range all {
		bySlug[p.GetSlug()] = p
	}
	if kw := bySlug["gta-v-premium-pc-steam-key-north-america"].GetKeywords(); !slices.Contains(kw, "grand theft auto") {
		t.Errorf("gta keywords = %v, want grand theft auto", kw)
	}
	for _, p := range all {
		if len(p.GetKeywords()) == 0 {
			t.Errorf("%s has no keywords", p.GetSlug())
		}
	}
	if _, ok := bySlug["offerless-test-game-pc-steam-key-global"]; ok {
		t.Error("offerless product listed")
	}

	games, err := client.ListCategoryProducts(ctx, &catalogv1.ListCategoryProductsRequest{Slug: "games", ViewerCountry: "LT"})
	if err != nil {
		t.Fatal(err)
	}
	for _, g := range games.GetProducts() {
		p, ok := bySlug[g.GetSlug()]
		if !ok {
			t.Errorf("%s missing from all products", g.GetSlug())
			continue
		}
		// Cards carry no keywords; everything else must match.
		p = proto.CloneOf(p)
		p.Keywords = nil
		if !proto.Equal(p, g) {
			t.Errorf("%s differs from games listing: %v vs %v", g.GetSlug(), p, g)
		}
	}

	if _, err := client.ListProducts(ctx, &catalogv1.ListProductsRequest{ViewerCountry: "lt"}); status.Code(err) != codes.InvalidArgument {
		t.Errorf("lowercase country: code = %v, want InvalidArgument", status.Code(err))
	}
}

func TestSellerNamesUnique(t *testing.T) {
	pool := testdb.Pool(t, testdb.Start(t))
	_, err := pool.Exec(context.Background(),
		`INSERT INTO sellers (name) SELECT name FROM sellers LIMIT 1`)
	if err == nil {
		t.Fatal("duplicate seller name inserted, want unique violation")
	}
}
