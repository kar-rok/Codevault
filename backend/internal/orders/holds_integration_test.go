//go:build integration

package orders_test

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Trol/Codevault/backend/internal/orders"
	"github.com/Trol/Codevault/backend/internal/testdb"
)

const (
	witcher = "the-witcher-3-pc-steam-key-north-america"
	celeste = "celeste-nintendo-switch-key-global"
)

type recordingInvalidator struct {
	mu    sync.Mutex
	slugs []string
}

func (r *recordingInvalidator) InvalidateProducts(_ context.Context, slugs []string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.slugs = append(r.slugs, slugs...)
	return nil
}

type clock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *clock) now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.t
}

func (c *clock) advance(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.t = c.t.Add(d)
}

type fixture struct {
	pool  *pgxpool.Pool
	store *orders.Store
	clock *clock
	inv   *recordingInvalidator
}

func setup(t *testing.T) fixture {
	t.Helper()
	pool := testdb.Pool(t, testdb.Start(t))
	c := &clock{t: time.Now()}
	inv := &recordingInvalidator{}
	return fixture{pool: pool, store: orders.NewStore(pool, c.now, inv), clock: c, inv: inv}
}

func stockOnHold(t *testing.T, pool *pgxpool.Pool, holdID string) []string {
	t.Helper()
	rows, err := pool.Query(context.Background(), `
		SELECT ks._id::text FROM key_stock ks JOIN holds h ON h._id = ks.hold_id
		WHERE h.public_id = $1 AND ks.state = 'reserved' ORDER BY ks._id`, holdID)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			t.Fatal(err)
		}
		ids = append(ids, id)
	}
	return ids
}

func countAvailable(t *testing.T, pool *pgxpool.Pool, slug, vendor string) int {
	t.Helper()
	var n int
	err := pool.QueryRow(context.Background(), `
		SELECT count(*) FROM key_stock ks
		JOIN offers o ON o._id = ks.offer_id JOIN products p ON p._id = o.product_id JOIN vendors v ON v._id = o.vendor_id
		WHERE p.slug = $1 AND v.name = $2 AND ks.state = 'available'`, slug, vendor).Scan(&n)
	if err != nil {
		t.Fatal(err)
	}
	return n
}

func TestHoldReserves(t *testing.T) {
	f := setup(t)
	id, short, err := f.store.Hold(context.Background(), "", []orders.Line{{Slug: witcher, Vendor: "GameNest", Qty: 2}})
	if err != nil {
		t.Fatal(err)
	}
	if len(short) != 0 {
		t.Fatalf("shortfall %v", short)
	}
	if len(id) != 14 || id[:2] != "h-" {
		t.Fatalf("id %q", id)
	}
	if got := len(stockOnHold(t, f.pool, id)); got != 2 {
		t.Fatalf("reserved %d, want 2", got)
	}
	if len(f.inv.slugs) == 0 || f.inv.slugs[0] != witcher {
		t.Fatalf("invalidated %v", f.inv.slugs)
	}
}

func TestHoldShortfall(t *testing.T) {
	f := setup(t)
	_, short, err := f.store.Hold(context.Background(), "", []orders.Line{{Slug: witcher, Vendor: "GameNest", Qty: 7}})
	if err != nil {
		t.Fatal(err)
	}
	want := orders.Shortfall{Slug: witcher, Vendor: "GameNest", Available: 5}
	if len(short) != 1 || short[0] != want {
		t.Fatalf("shortfall %v, want %v", short, want)
	}
}

func TestHoldUnknownOffer(t *testing.T) {
	f := setup(t)
	_, _, err := f.store.Hold(context.Background(), "", []orders.Line{{Slug: witcher, Vendor: "Nobody", Qty: 1}})
	if !errors.Is(err, orders.ErrInvalid) {
		t.Fatalf("err %v, want ErrInvalid", err)
	}
}

func TestHoldShrinkReleases(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	id, _, err := f.store.Hold(ctx, "", []orders.Line{
		{Slug: witcher, Vendor: "GameNest", Qty: 3},
		{Slug: celeste, Vendor: "KeyHarbor", Qty: 1},
	})
	if err != nil {
		t.Fatal(err)
	}
	same, _, err := f.store.Hold(ctx, id, []orders.Line{{Slug: witcher, Vendor: "GameNest", Qty: 1}})
	if err != nil {
		t.Fatal(err)
	}
	if same != id {
		t.Fatalf("hold id changed %q → %q", id, same)
	}
	if got := len(stockOnHold(t, f.pool, id)); got != 1 {
		t.Fatalf("reserved %d, want 1", got)
	}
	if got := countAvailable(t, f.pool, witcher, "GameNest"); got != 4 {
		t.Fatalf("witcher available %d, want 4", got)
	}
	if got := countAvailable(t, f.pool, celeste, "KeyHarbor"); got != 5 {
		t.Fatalf("dropped line not released: available %d", got)
	}
}

func TestHoldExpiredStockIsFree(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	line := []orders.Line{{Slug: witcher, Vendor: "GameNest", Qty: 5}}
	a, _, err := f.store.Hold(ctx, "", line)
	if err != nil {
		t.Fatal(err)
	}
	rowsA := stockOnHold(t, f.pool, a)
	f.clock.advance(16 * time.Minute)
	b, short, err := f.store.Hold(ctx, "", line)
	if err != nil {
		t.Fatal(err)
	}
	if len(short) != 0 {
		t.Fatalf("shortfall %v", short)
	}
	rowsB := stockOnHold(t, f.pool, b)
	if len(rowsB) != 5 || rowsB[0] != rowsA[0] || rowsB[4] != rowsA[4] {
		t.Fatalf("B rows %v, A rows %v", rowsB, rowsA)
	}
}

func TestHoldConcurrent(t *testing.T) {
	f := setup(t)
	const buyers = 20
	var wg sync.WaitGroup
	results := make(chan string, buyers)
	errs := make(chan error, buyers)
	for range buyers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			id, short, err := f.store.Hold(context.Background(), "", []orders.Line{{Slug: witcher, Vendor: "GameNest", Qty: 1}})
			if err != nil {
				errs <- err
				return
			}
			if len(short) == 0 {
				results <- id
			}
		}()
	}
	wg.Wait()
	close(results)
	close(errs)
	for err := range errs {
		t.Fatal(err)
	}
	seen := map[string]bool{}
	winners := 0
	for id := range results {
		winners++
		rows := stockOnHold(t, f.pool, id)
		if len(rows) != 1 {
			t.Fatalf("hold %s has %d rows", id, len(rows))
		}
		seen[rows[0]] = true
	}
	if winners != 5 || len(seen) != 5 {
		t.Fatalf("winners %d, distinct stock %d; want 5/5", winners, len(seen))
	}
}

func TestReleaseHold(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	id, _, err := f.store.Hold(ctx, "", []orders.Line{{Slug: witcher, Vendor: "GameNest", Qty: 3}})
	if err != nil {
		t.Fatal(err)
	}
	if err := f.store.ReleaseHold(ctx, id); err != nil {
		t.Fatal(err)
	}
	if got := countAvailable(t, f.pool, witcher, "GameNest"); got != 5 {
		t.Fatalf("available %d, want 5", got)
	}
	if err := f.store.ReleaseHold(ctx, "h-nonexistent0"); !errors.Is(err, orders.ErrNotFound) {
		t.Fatalf("err %v, want ErrNotFound", err)
	}
}
