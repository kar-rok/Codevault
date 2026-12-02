//go:build integration

package catalog_test

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/redis/go-redis/v9"

	catalogv1 "github.com/Trol/Codevault/backend/gen/codevault/catalog/v1"
	"github.com/Trol/Codevault/backend/internal/catalog"
	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/orders"
	"github.com/Trol/Codevault/backend/internal/testdb"
	"github.com/Trol/Codevault/backend/internal/testredis"
)

// fakeStore returns fixed rows and counts calls per method.
type fakeStore struct {
	mu       sync.Mutex
	calls    map[string]int
	products int // products in the "games" category
}

func (f *fakeStore) hit(name string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.calls == nil {
		f.calls = map[string]int{}
	}
	f.calls[name]++
}

func (f *fakeStore) count(name string) int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.calls[name]
}

func (f *fakeStore) LandingItems(context.Context) ([]db.ListCollectionProductsRow, error) {
	f.hit("landing")
	return []db.ListCollectionProductsRow{{CollectionKey: "recommended", Slug: "abc"}}, nil
}

func (f *fakeStore) Brands(context.Context) ([]db.ListBrandsRow, error) {
	f.hit("brands")
	return []db.ListBrandsRow{{Slug: "steam", Title: "Steam"}}, nil
}

func (f *fakeStore) CategoryPage(_ context.Context, slug string) (catalog.CategoryPage, error) {
	f.hit("category:" + slug)
	if slug != "games" {
		return catalog.CategoryPage{}, pgx.ErrNoRows
	}
	page := catalog.CategoryPage{Category: db.GetCategoryBySlugRow{Slug: "games", Title: "Games"}}
	for range f.products {
		page.Products = append(page.Products, db.ListCategoryProductsRow{Slug: "p"})
	}
	return page, nil
}

func (f *fakeStore) Sales(context.Context, time.Time) ([]db.ListUpcomingGlobalSalesRow, error) {
	f.hit("sales")
	return []db.ListUpcomingGlobalSalesRow{{DiscountValue: 10}}, nil
}

func (f *fakeStore) ProductPage(_ context.Context, slug string) (catalog.ProductPage, error) {
	f.hit("product:" + slug)
	if slug != "elden-ring" {
		return catalog.ProductPage{}, pgx.ErrNoRows
	}
	return catalog.ProductPage{
		Product: db.GetProductBySlugRow{Slug: slug, Name: "Elden Ring", MinSpecs: []byte(`{"os":"Windows"}`)},
		Offers:  []db.ListProductOffersRow{{VendorName: "PixelVault", PriceCents: 999, VendorRating: 9.8}},
	}, nil
}

func (f *fakeStore) AllProducts(context.Context) ([]db.ListAllProductsRow, error) {
	f.hit("all-products")
	return []db.ListAllProductsRow{{Slug: "abc", Name: "Abc"}}, nil
}

func (f *fakeStore) Regions(context.Context) ([]db.ListRegionsRow, error) {
	f.hit("regions")
	return []db.ListRegionsRow{{Key: "eu", Name: "Europe"}}, nil
}

// waitKey polls until key exists, since cache writes are asynchronous.
func waitKey(t *testing.T, rdb *redis.Client, key string) {
	t.Helper()
	for range 100 {
		if n, _ := rdb.Exists(context.Background(), key).Result(); n == 1 {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("key %s never written", key)
}

func TestCachedStore(t *testing.T) {
	ctx := context.Background()
	rdb := testredis.Start(t)
	now := time.Now()

	fresh := func(t *testing.T, ttl catalog.CacheTTL) (*fakeStore, catalog.Store) {
		t.Helper()
		if err := rdb.FlushDB(ctx).Err(); err != nil {
			t.Fatal(err)
		}
		f := &fakeStore{products: 2}
		return f, catalog.NewCachedStore(f, rdb, ttl)
	}

	t.Run("miss then hit", func(t *testing.T) {
		f, s := fresh(t, catalog.DefaultCacheTTL)
		calls := []struct {
			name, key string
			call      func() (any, error)
		}{
			{"landing", "catalog:v3:landing-items", func() (any, error) { return s.LandingItems(ctx) }},
			{"brands", "catalog:v3:brands", func() (any, error) { return s.Brands(ctx) }},
			{"regions", "catalog:v3:regions", func() (any, error) { return s.Regions(ctx) }},
			{"sales", "catalog:v3:sales", func() (any, error) { return s.Sales(ctx, now) }},
			{"category:games", "catalog:v3:category:games", func() (any, error) { return s.CategoryPage(ctx, "games") }},
			{"product:elden-ring", "catalog:v3:product:elden-ring", func() (any, error) { return s.ProductPage(ctx, "elden-ring") }},
			{"all-products", "catalog:v3:all-products", func() (any, error) { return s.AllProducts(ctx) }},
		}
		for _, c := range calls {
			first, err := c.call()
			if err != nil {
				t.Fatalf("%s: %v", c.name, err)
			}
			waitKey(t, rdb, c.key)
			second, err := c.call()
			if err != nil {
				t.Fatalf("%s: %v", c.name, err)
			}
			if got := f.count(c.name); got != 1 {
				t.Errorf("%s: inner calls = %d, want 1", c.name, got)
			}
			if !equalJSON(t, first, second) {
				t.Errorf("%s: cached %v != fresh %v", c.name, second, first)
			}
		}
		keys, _ := rdb.Keys(ctx, "*").Result()
		slices.Sort(keys)
		want := []string{"catalog:v3:all-products", "catalog:v3:brands", "catalog:v3:category:games", "catalog:v3:landing-items", "catalog:v3:product:elden-ring", "catalog:v3:regions", "catalog:v3:sales"}
		if !slices.Equal(keys, want) {
			t.Errorf("keys = %v, want %v", keys, want)
		}
	})

	t.Run("product cached for 60s, missing product briefly", func(t *testing.T) {
		f, s := fresh(t, catalog.DefaultCacheTTL)
		if _, err := s.ProductPage(ctx, "elden-ring"); err != nil {
			t.Fatal(err)
		}
		waitKey(t, rdb, "catalog:v3:product:elden-ring")
		if ttl := rdb.TTL(ctx, "catalog:v3:product:elden-ring").Val(); ttl < 55*time.Second || ttl > 60*time.Second {
			t.Errorf("product TTL = %v, want ~60s", ttl)
		}
		for range 2 {
			if _, err := s.ProductPage(ctx, "nope"); !errors.Is(err, pgx.ErrNoRows) {
				t.Fatalf("err = %v, want ErrNoRows", err)
			}
			waitKey(t, rdb, "catalog:v3:product:nope")
		}
		if got := f.count("product:nope"); got != 1 {
			t.Errorf("inner calls = %d, want 1", got)
		}
		if ttl := rdb.TTL(ctx, "catalog:v3:product:nope").Val(); ttl > 30*time.Second {
			t.Errorf("missing TTL = %v, want <= 30s", ttl)
		}
	})

	t.Run("missing category cached briefly", func(t *testing.T) {
		ttl := catalog.DefaultCacheTTL
		ttl.Missing = 200 * time.Millisecond
		f, s := fresh(t, ttl)
		for range 2 {
			if _, err := s.CategoryPage(ctx, "nope"); !errors.Is(err, pgx.ErrNoRows) {
				t.Fatalf("err = %v, want ErrNoRows", err)
			}
			waitKey(t, rdb, "catalog:v3:category:nope")
		}
		if got := f.count("category:nope"); got != 1 {
			t.Errorf("inner calls = %d, want 1", got)
		}
		time.Sleep(300 * time.Millisecond)
		if _, err := s.CategoryPage(ctx, "nope"); !errors.Is(err, pgx.ErrNoRows) {
			t.Fatalf("err = %v, want ErrNoRows", err)
		}
		if got := f.count("category:nope"); got != 2 {
			t.Errorf("inner calls after expiry = %d, want 2", got)
		}
	})

	t.Run("empty category is not missing", func(t *testing.T) {
		f, s := fresh(t, catalog.DefaultCacheTTL)
		f.products = 0
		for range 2 {
			page, err := s.CategoryPage(ctx, "games")
			if err != nil {
				t.Fatal(err)
			}
			if page.Category.Slug != "games" || len(page.Products) != 0 {
				t.Errorf("page = %+v", page)
			}
			waitKey(t, rdb, "catalog:v3:category:games")
		}
		if got := f.count("category:games"); got != 1 {
			t.Errorf("inner calls = %d, want 1", got)
		}
	})

	t.Run("corrupt value is a miss and gets overwritten", func(t *testing.T) {
		f, s := fresh(t, catalog.DefaultCacheTTL)
		rdb.Set(ctx, "catalog:v3:brands", "{", 0)
		brands, err := s.Brands(ctx)
		if err != nil || len(brands) != 1 {
			t.Fatalf("brands = %v, %v", brands, err)
		}
		if f.count("brands") != 1 {
			t.Error("inner not called on corrupt value")
		}
		for range 100 {
			if v, _ := rdb.Get(ctx, "catalog:v3:brands").Result(); v != "{" {
				return
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Error("corrupt value never overwritten")
	})

	t.Run("write survives cancelled request", func(t *testing.T) {
		_, s := fresh(t, catalog.DefaultCacheTTL)
		reqCtx, cancel := context.WithCancel(ctx)
		if _, err := s.Regions(reqCtx); err != nil {
			t.Fatal(err)
		}
		cancel()
		waitKey(t, rdb, "catalog:v3:regions")
	})

	t.Run("redis accepts but never replies", func(t *testing.T) {
		lis, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = lis.Close() })
		go func() {
			for {
				conn, err := lis.Accept()
				if err != nil {
					return
				}
				t.Cleanup(func() { _ = conn.Close() }) // hold open, never answer
			}
		}()
		stalled := redis.NewClient(catalog.RedisOptions(&redis.Options{Addr: lis.Addr().String()}, catalog.DefaultCacheTTL))
		t.Cleanup(func() { _ = stalled.Close() })
		s := catalog.NewCachedStore(&fakeStore{products: 1}, stalled, catalog.DefaultCacheTTL)
		for range 3 {
			start := time.Now()
			if _, err := s.Brands(ctx); err != nil {
				t.Fatal(err)
			}
			if d := time.Since(start); d > 150*time.Millisecond {
				t.Errorf("call took %v, want <= ~50ms", d)
			}
		}
	})

	t.Run("redis unreachable or slow", func(t *testing.T) {
		for _, addr := range []string{"127.0.0.1:1", "10.255.255.1:6379"} {
			down := redis.NewClient(catalog.RedisOptions(&redis.Options{Addr: addr}, catalog.DefaultCacheTTL))
			t.Cleanup(func() { _ = down.Close() })
			f := &fakeStore{products: 1}
			s := catalog.NewCachedStore(f, down, catalog.DefaultCacheTTL)
			start := time.Now()
			page, err := s.CategoryPage(ctx, "games")
			if err != nil || len(page.Products) != 1 {
				t.Errorf("%s: page = %+v, err = %v", addr, page, err)
			}
			if d := time.Since(start); d > 150*time.Millisecond {
				t.Errorf("%s: took %v, want <= ~50ms", addr, d)
			}
		}
	})
}

func equalJSON(t *testing.T, a, b any) bool {
	t.Helper()
	ja, err := json.Marshal(a)
	if err != nil {
		t.Fatal(err)
	}
	jb, err := json.Marshal(b)
	if err != nil {
		t.Fatal(err)
	}
	return string(ja) == string(jb)
}

func TestInvalidateProducts(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	rdb := testredis.Start(t)
	cached := catalog.NewCachedStore(catalog.NewPGStore(db.New(pool), time.Now), rdb, catalog.DefaultCacheTTL)
	svc := testdb.Serve(t, catalog.NewService(cached, time.Now))
	holds := orders.NewStore(pool, time.Now, cached)

	const slug, vendor = "minecraft-key-europe", "PixelVault"
	pixelVault := func() int32 {
		t.Helper()
		resp, err := svc.GetProduct(ctx, &catalogv1.GetProductRequest{Slug: slug, ViewerCountry: "LT"})
		if err != nil {
			t.Fatal(err)
		}
		for _, o := range append(resp.GetRecommended(), resp.GetOthers()...) {
			if o.GetVendorName() == vendor {
				return o.GetInStock()
			}
		}
		t.Fatal("offer missing")
		return 0
	}

	if got := pixelVault(); got != 5 {
		t.Fatalf("before hold = %d, want 5", got)
	}
	holdID, _, err := holds.Hold(ctx, "", []orders.Line{{Slug: slug, Vendor: vendor, Qty: 2}})
	if err != nil {
		t.Fatal(err)
	}
	if got := pixelVault(); got != 3 {
		t.Errorf("after hold = %d, want 3 (cache not invalidated)", got)
	}
	if err := holds.ReleaseHold(ctx, holdID); err != nil {
		t.Fatal(err)
	}
	if got := pixelVault(); got != 5 {
		t.Errorf("after release = %d, want 5", got)
	}
}
