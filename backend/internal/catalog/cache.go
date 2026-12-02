package catalog

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/redis/go-redis/v9"

	"github.com/Trol/Codevault/backend/internal/db"
)

// keyPrefix is bumped whenever a cached value's shape changes.
const keyPrefix = "catalog:v3:"

// CacheTTL configures CachedStore lifetimes and the per-call Redis timeout.
type CacheTTL struct {
	Default time.Duration // landing items, brands, categories, regions
	Missing time.Duration // marker for a category that does not exist
	Sales   time.Duration // bounds how fast a newly added sale appears
	Product time.Duration // product page: product + offers
	Timeout time.Duration // per Redis get or set
}

// DefaultCacheTTL is the production configuration.
var DefaultCacheTTL = CacheTTL{
	Default: 10 * time.Minute,
	Missing: 30 * time.Second,
	Sales:   60 * time.Second,
	Product: 60 * time.Second,
	Timeout: 50 * time.Millisecond,
}

// CachedStore is cache-aside over another Store. Redis failures never fail a
// read: they are logged and the inner store answers.
type CachedStore struct {
	inner Store
	rdb   *redis.Client
	ttl   CacheTTL
}

// NewCachedStore wraps inner with a Redis cache.
func NewCachedStore(inner Store, rdb *redis.Client, ttl CacheTTL) *CachedStore {
	return &CachedStore{inner: inner, rdb: rdb, ttl: ttl}
}

func (s *CachedStore) LandingItems(ctx context.Context) ([]db.ListCollectionProductsRow, error) {
	return getOrLoad(ctx, s, "landing-items", s.ttl.Default, func() ([]db.ListCollectionProductsRow, error) {
		return s.inner.LandingItems(ctx)
	})
}

func (s *CachedStore) Brands(ctx context.Context) ([]db.ListBrandsRow, error) {
	return getOrLoad(ctx, s, "brands", s.ttl.Default, func() ([]db.ListBrandsRow, error) {
		return s.inner.Brands(ctx)
	})
}

func (s *CachedStore) AllProducts(ctx context.Context) ([]db.ListAllProductsRow, error) {
	return getOrLoad(ctx, s, "all-products", s.ttl.Default, func() ([]db.ListAllProductsRow, error) {
		return s.inner.AllProducts(ctx)
	})
}

func (s *CachedStore) Regions(ctx context.Context) ([]db.ListRegionsRow, error) {
	return getOrLoad(ctx, s, "regions", s.ttl.Default, func() ([]db.ListRegionsRow, error) {
		return s.inner.Regions(ctx)
	})
}

// Sales caches every not-yet-ended sale with its window; the service filters
// by the request's time, so a sale starts and ends exactly on time.
// now only bounds the Postgres query (drops ended sales). It is not part of
// the key: the service re-filters each row by the request's time, so one
// cached list serves every request until it expires.
func (s *CachedStore) Sales(ctx context.Context, now time.Time) ([]db.ListUpcomingGlobalSalesRow, error) {
	return getOrLoad(ctx, s, "sales", s.ttl.Sales, func() ([]db.ListUpcomingGlobalSalesRow, error) {
		return s.inner.Sales(ctx, now)
	})
}

// cachedCategory records a missing category too, so bad slugs skip Postgres.
type cachedCategory struct {
	Missing bool         `json:"missing,omitempty"`
	Page    CategoryPage `json:"page"`
}

func (s *CachedStore) CategoryPage(ctx context.Context, slug string) (CategoryPage, error) {
	key := keyPrefix + "category:" + slug
	var c cachedCategory
	if s.get(ctx, key, &c) {
		if c.Missing {
			return CategoryPage{}, pgx.ErrNoRows
		}
		return c.Page, nil
	}
	page, err := s.inner.CategoryPage(ctx, slug)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		s.set(ctx, key, cachedCategory{Missing: true}, s.ttl.Missing)
		return CategoryPage{}, err
	case err != nil:
		return CategoryPage{}, err
	}
	s.set(ctx, key, cachedCategory{Page: page}, s.ttl.Default)
	return page, nil
}

// cachedProduct records a missing product too, like cachedCategory.
type cachedProduct struct {
	Missing bool        `json:"missing,omitempty"`
	Page    ProductPage `json:"page"`
}

func (s *CachedStore) ProductPage(ctx context.Context, slug string) (ProductPage, error) {
	key := keyPrefix + "product:" + slug
	var c cachedProduct
	if s.get(ctx, key, &c) {
		if c.Missing {
			return ProductPage{}, pgx.ErrNoRows
		}
		return c.Page, nil
	}
	page, err := s.inner.ProductPage(ctx, slug)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		s.set(ctx, key, cachedProduct{Missing: true}, s.ttl.Missing)
		return ProductPage{}, err
	case err != nil:
		return ProductPage{}, err
	}
	s.set(ctx, key, cachedProduct{Page: page}, s.ttl.Product)
	return page, nil
}

// InvalidateProducts drops every entry that can carry the stock of slugs: the
// product pages, the all-products list, and the landing and category lists.
// Unlike reads, a Redis failure is returned so the caller can log it.
func (s *CachedStore) InvalidateProducts(ctx context.Context, slugs []string) error {
	keys := []string{keyPrefix + "all-products", keyPrefix + "landing-items"}
	for _, slug := range slugs {
		keys = append(keys, keyPrefix+"product:"+slug)
	}
	categories, err := s.scanKeys(ctx, keyPrefix+"category:*")
	if err != nil {
		return fmt.Errorf("catalog cache: scan categories: %w", err)
	}
	keys = append(keys, categories...)
	ctx, cancel := context.WithTimeout(ctx, s.ttl.Timeout)
	defer cancel()
	if err := s.rdb.Del(ctx, keys...).Err(); err != nil {
		return fmt.Errorf("catalog cache: invalidate: %w", err)
	}
	return nil
}

func (s *CachedStore) scanKeys(ctx context.Context, pattern string) ([]string, error) {
	ctx, cancel := context.WithTimeout(ctx, s.ttl.Timeout)
	defer cancel()
	var keys []string
	iter := s.rdb.Scan(ctx, 0, pattern, 100).Iterator()
	for iter.Next(ctx) {
		keys = append(keys, iter.Val())
	}
	return keys, iter.Err()
}

// getOrLoad returns the cached value under name, or loads and caches it.
func getOrLoad[T any](ctx context.Context, s *CachedStore, name string, ttl time.Duration, load func() (T, error)) (T, error) {
	key := keyPrefix + name
	var v T
	if s.get(ctx, key, &v) {
		return v, nil
	}
	v, err := load()
	if err != nil {
		return v, err
	}
	s.set(ctx, key, v, ttl)
	return v, nil
}

// get reports whether key held a decodable value, decoding it into dst.
func (s *CachedStore) get(ctx context.Context, key string, dst any) bool {
	ctx, cancel := context.WithTimeout(ctx, s.ttl.Timeout)
	defer cancel()
	raw, err := s.rdb.Get(ctx, key).Bytes()
	if errors.Is(err, redis.Nil) {
		return false
	}
	if err != nil {
		log.Printf("catalog cache: get %s: %v", key, err)
		return false
	}
	if err := json.Unmarshal(raw, dst); err != nil {
		log.Printf("catalog cache: decode %s: %v", key, err)
		return false
	}
	return true
}

// set writes in the background so a miss never waits on Redis twice. The
// write outlives the request's cancellation but not its own timeout.
func (s *CachedStore) set(ctx context.Context, key string, v any, ttl time.Duration) {
	raw, err := json.Marshal(v)
	if err != nil {
		log.Printf("catalog cache: encode %s: %v", key, err)
		return
	}
	ctx = context.WithoutCancel(ctx)
	go func() {
		ctx, cancel := context.WithTimeout(ctx, s.ttl.Timeout)
		defer cancel()
		if err := s.rdb.Set(ctx, key, raw, ttl).Err(); err != nil {
			log.Printf("catalog cache: set %s: %v", key, err)
		}
	}()
}

// RedisOptions makes the client honour ttl.Timeout on every call: socket
// reads and writes follow the context deadline, there are no retries, and a
// busy pool is not waited on longer than one call may take.
func RedisOptions(opts *redis.Options, ttl CacheTTL) *redis.Options {
	opts.ContextTimeoutEnabled = true
	opts.MaxRetries = -1
	opts.DialTimeout = ttl.Timeout
	opts.ReadTimeout = ttl.Timeout
	opts.WriteTimeout = ttl.Timeout
	opts.PoolTimeout = ttl.Timeout
	return opts
}
