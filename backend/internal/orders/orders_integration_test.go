//go:build integration

package orders_test

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"testing"
	"time"

	"github.com/Trol/Codevault/backend/internal/orders"
)

func flatPrice(_ context.Context, lines []orders.Line) ([]int32, error) {
	prices := make([]int32, len(lines))
	for i := range prices {
		prices[i] = 1000
	}
	return prices, nil
}

func newOrder(t *testing.T, f fixture, qty int32, method orders.Method) (string, orders.Created) {
	t.Helper()
	ctx := context.Background()
	lines := []orders.Line{{Slug: witcher, Vendor: "GameNest", Qty: qty}}
	hold, _, err := f.store.Hold(ctx, "", lines)
	if err != nil {
		t.Fatal(err)
	}
	c, err := f.store.CreateOrder(ctx, orders.NewOrder{HoldID: hold, Lines: lines, Method: method, Email: "a@b.c"}, flatPrice)
	if err != nil {
		t.Fatal(err)
	}
	if len(c.Short) != 0 || len(c.OrderID) != 14 || c.OrderID[:2] != "o-" || len(c.AccessToken) != 43 {
		t.Fatalf("created %+v", c)
	}
	return hold, c
}

func orderStatus(t *testing.T, f fixture, id string) string {
	t.Helper()
	var s string
	if err := f.pool.QueryRow(context.Background(), `SELECT status FROM orders WHERE public_id = $1`, id).Scan(&s); err != nil {
		t.Fatal(err)
	}
	return s
}

func TestCreateOrderAndApprove(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	_, c := newOrder(t, f, 2, "stripe")
	var sub, fee, total int32
	err := f.pool.QueryRow(ctx, `SELECT subtotal_cents, fee_cents, total_cents FROM orders WHERE public_id = $1`, c.OrderID).Scan(&sub, &fee, &total)
	if err != nil {
		t.Fatal(err)
	}
	if sub != 2000 || fee != 110 || total != 2110 {
		t.Fatalf("amounts %d %d %d", sub, fee, total)
	}
	if err := f.store.Settle(ctx, c.OrderID, true, false); err != nil {
		t.Fatal(err)
	}
	if s := orderStatus(t, f, c.OrderID); s != "fulfilled" {
		t.Fatalf("status %s", s)
	}
	rows, err := f.pool.Query(ctx, `
		SELECT k.public_id, ks.code, ks.state FROM keys k
		JOIN key_stock ks ON ks._id = k.stock_id
		JOIN order_items oi ON oi._id = k.order_item_id
		JOIN orders o ON o._id = oi.order_id
		WHERE o.public_id = $1 AND o.hold_id IS NULL`, c.OrderID)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	codes := map[string]bool{}
	for rows.Next() {
		var pid, code, state string
		if err := rows.Scan(&pid, &code, &state); err != nil {
			t.Fatal(err)
		}
		if len(pid) != 14 || pid[:2] != "k-" || state != "sold" {
			t.Fatalf("key %s state %s", pid, state)
		}
		codes[code] = true
	}
	if len(codes) != 2 {
		t.Fatalf("distinct codes %d, want 2", len(codes))
	}
}

func TestSettleTwiceConflicts(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	_, c := newOrder(t, f, 1, "stripe")
	if err := f.store.Settle(ctx, c.OrderID, true, false); err != nil {
		t.Fatal(err)
	}
	if err := f.store.Settle(ctx, c.OrderID, true, false); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("err %v, want ErrConflict", err)
	}
	if err := f.store.Settle(ctx, "o-nope", true, false); !errors.Is(err, orders.ErrNotFound) {
		t.Fatalf("err %v, want ErrNotFound", err)
	}
}

func TestDeclineKeepsHold(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	hold, c := newOrder(t, f, 2, "stripe")
	if err := f.store.Settle(ctx, c.OrderID, false, true); err != nil {
		t.Fatal(err)
	}
	if s := orderStatus(t, f, c.OrderID); s != "declined" {
		t.Fatalf("status %s", s)
	}
	if got := len(stockOnHold(t, f.pool, hold)); got != 2 {
		t.Fatalf("held %d, want 2", got)
	}
	if err := f.store.Settle(ctx, c.OrderID, true, false); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("err %v, want ErrConflict", err)
	}
}

func TestProviderDeclineReleases(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	hold, c := newOrder(t, f, 2, "bank-seb")
	if err := f.store.Settle(ctx, c.OrderID, false, false); err != nil {
		t.Fatal(err)
	}
	if got := len(stockOnHold(t, f.pool, hold)); got != 0 {
		t.Fatalf("held %d, want 0", got)
	}
	if got := countAvailable(t, f.pool, witcher, "GameNest"); got != 5 {
		t.Fatalf("available %d, want 5", got)
	}
}

func TestCreateOrderExtendsHold(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	hold, c := newOrder(t, f, 1, "bank-seb")
	var expires time.Time
	if err := f.pool.QueryRow(ctx, `SELECT expires_at FROM holds WHERE public_id = $1`, hold).Scan(&expires); err != nil {
		t.Fatal(err)
	}
	if expires.Before(f.clock.now().Add(orders.HoldTTL - time.Second)) {
		t.Fatalf("hold expires %v", expires)
	}
	_ = c
}

func TestCreateOrderExpiredHoldShortfall(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	lines := []orders.Line{{Slug: witcher, Vendor: "GameNest", Qty: 5}}
	hold, _, err := f.store.Hold(ctx, "", lines)
	if err != nil {
		t.Fatal(err)
	}
	f.clock.advance(16 * time.Minute)
	if _, _, err := f.store.Hold(ctx, "", []orders.Line{{Slug: witcher, Vendor: "GameNest", Qty: 3}}); err != nil {
		t.Fatal(err)
	}
	c, err := f.store.CreateOrder(ctx, orders.NewOrder{HoldID: hold, Lines: lines, Method: "stripe", Email: "a@b.c"}, flatPrice)
	if err != nil {
		t.Fatal(err)
	}
	want := orders.Shortfall{Slug: witcher, Vendor: "GameNest", Available: 2}
	if len(c.Short) != 1 || c.Short[0] != want || c.OrderID != "" || c.AccessToken != "" {
		t.Fatalf("created %+v", c)
	}
	var n int
	if err := f.pool.QueryRow(ctx, `SELECT count(*) FROM orders`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("orders %d, err %v", n, err)
	}
}

func TestCreateOrderUnknownMethod(t *testing.T) {
	f := setup(t)
	_, err := f.store.CreateOrder(context.Background(), orders.NewOrder{
		Lines: []orders.Line{{Slug: witcher, Vendor: "GameNest", Qty: 1}}, Method: "cash", Email: "a@b.c",
	}, flatPrice)
	if !errors.Is(err, orders.ErrInvalid) {
		t.Fatalf("err %v, want ErrInvalid", err)
	}
}

func TestTokenStoredHashed(t *testing.T) {
	f := setup(t)
	_, c := newOrder(t, f, 1, "stripe")
	var stored []byte
	err := f.pool.QueryRow(context.Background(), `SELECT access_token_hash FROM orders WHERE public_id = $1`, c.OrderID).Scan(&stored)
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256([]byte(c.AccessToken))
	if bytes.Equal(stored, []byte(c.AccessToken)) || !bytes.Equal(stored, sum[:]) {
		t.Fatalf("stored %x", stored)
	}
}

// A new attempt on a hold supersedes its unsettled one: two tabs, or provider
// then card, never leave an order stuck incomplete.
func TestCreateOrderDeclinesEarlierAttempt(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	hold, first := newOrder(t, f, 1, "stripe")
	lines := []orders.Line{{Slug: witcher, Vendor: "GameNest", Qty: 1}}
	second, err := f.store.CreateOrder(ctx, orders.NewOrder{HoldID: hold, Lines: lines, Method: "stripe", Email: "a@b.c"}, flatPrice)
	if err != nil || second.OrderID == "" {
		t.Fatalf("second %+v err %v", second, err)
	}
	if s := orderStatus(t, f, first.OrderID); s != "declined" {
		t.Fatalf("first status %s, want declined", s)
	}
	if err := f.store.Settle(ctx, first.OrderID, true, false); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("settle first: err %v, want ErrConflict", err)
	}
	if err := f.store.Settle(ctx, second.OrderID, true, false); err != nil {
		t.Fatal(err)
	}
}
