//go:build integration

package cart_test

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	cartv1 "github.com/Trol/Codevault/backend/gen/codevault/cart/v1"
	"github.com/Trol/Codevault/backend/internal/testdb"
)

func line(slug, vendor string, qty int32) *cartv1.CartLine {
	return &cartv1.CartLine{ProductSlug: slug, Vendor: vendor, Qty: qty}
}

func lines(t *testing.T, c cartv1.CartServiceClient, ctx context.Context) []*cartv1.CartLine {
	t.Helper()
	res, err := c.GetCart(ctx, &cartv1.GetCartRequest{})
	if err != nil {
		t.Fatal(err)
	}
	return res.GetLines()
}

func TestCartIsPerUserAndExpires(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	c := testdb.CartClient(t, pool)
	alice := testdb.WithSession(ctx, testdb.NewSession(t, pool, "alice", time.Hour))
	bob := testdb.WithSession(ctx, testdb.NewSession(t, pool, "bob", time.Hour))

	if _, err := c.GetCart(ctx, &cartv1.GetCartRequest{}); status.Code(err) != codes.Unauthenticated {
		t.Fatalf("anonymous get = %v, want Unauthenticated", err)
	}
	if _, err := c.SetCart(ctx, &cartv1.SetCartRequest{Lines: []*cartv1.CartLine{line("a", "V", 1)}}); status.Code(err) != codes.Unauthenticated {
		t.Fatalf("anonymous set = %v, want Unauthenticated", err)
	}

	if _, err := c.SetCart(alice, &cartv1.SetCartRequest{Lines: []*cartv1.CartLine{line("elden-ring", "PixelVault", 2)}}); err != nil {
		t.Fatal(err)
	}
	if got := lines(t, c, alice); len(got) != 1 || got[0].GetProductSlug() != "elden-ring" || got[0].GetQty() != 2 {
		t.Fatalf("alice cart = %v", got)
	}
	if got := lines(t, c, bob); len(got) != 0 {
		t.Fatalf("bob sees alice's cart: %v", got)
	}

	if _, err := pool.Exec(ctx, "UPDATE carts SET expires_at = now() - interval '1 second' WHERE user_id = 'alice'"); err != nil {
		t.Fatal(err)
	}
	if got := lines(t, c, alice); len(got) != 0 {
		t.Fatalf("expired cart = %v", got)
	}
	// A write after expiry starts a fresh 3 days.
	if _, err := c.SetCart(alice, &cartv1.SetCartRequest{Lines: []*cartv1.CartLine{line("hades", "V", 1)}}); err != nil {
		t.Fatal(err)
	}
	var days float64
	if err := pool.QueryRow(ctx, "SELECT extract(epoch FROM expires_at - now()) / 86400 FROM carts WHERE user_id = 'alice'").Scan(&days); err != nil {
		t.Fatal(err)
	}
	if days < 2.99 || days > 3.01 {
		t.Fatalf("cart kept for %.3f days, want 3", days)
	}

	if _, err := c.SetCart(alice, &cartv1.SetCartRequest{}); err != nil {
		t.Fatal(err)
	}
	if n := countCarts(t, ctx, pool, "alice"); n != 0 {
		t.Fatalf("empty cart left %d rows", n)
	}

	if _, err := c.SetCart(bob, &cartv1.SetCartRequest{Lines: []*cartv1.CartLine{line("hades", "V", 1)}}); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, "DELETE FROM users WHERE id = 'bob'"); err != nil {
		t.Fatal(err)
	}
	if n := countCarts(t, ctx, pool, "bob"); n != 0 {
		t.Fatalf("deleted user's cart survived: %d rows", n)
	}
}

func TestCartNormalisesLines(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	c := testdb.CartClient(t, pool)
	alice := testdb.WithSession(ctx, testdb.NewSession(t, pool, "alice", time.Hour))

	res, err := c.SetCart(alice, &cartv1.SetCartRequest{Lines: []*cartv1.CartLine{
		line("a", "V", 7), line("b", "V", 1), line("a", "V", 6),
	}})
	if err != nil {
		t.Fatal(err)
	}
	if got := res.GetLines(); len(got) != 2 || got[0].GetQty() != 10 || got[1].GetProductSlug() != "b" {
		t.Fatalf("stored = %v", got)
	}
	if got := lines(t, c, alice); len(got) != 2 || got[0].GetQty() != 10 {
		t.Fatalf("read back = %v", got)
	}

	tooMany := make([]*cartv1.CartLine, 21)
	for i := range tooMany {
		tooMany[i] = line(fmt.Sprintf("p%d", i), "V", 1)
	}
	for name, req := range map[string]*cartv1.SetCartRequest{
		"21 lines":  {Lines: tooMany},
		"qty 0":     {Lines: []*cartv1.CartLine{line("a", "V", 0)}},
		"qty 11":    {Lines: []*cartv1.CartLine{line("a", "V", 11)}},
		"bad slug":  {Lines: []*cartv1.CartLine{line("A B", "V", 1)}},
		"no vendor": {Lines: []*cartv1.CartLine{line("a", "", 1)}},
	} {
		if _, err := c.SetCart(alice, req); status.Code(err) != codes.InvalidArgument {
			t.Errorf("%s = %v, want InvalidArgument", name, err)
		}
	}
}

func countCarts(t *testing.T, ctx context.Context, pool *pgxpool.Pool, userID string) int {
	t.Helper()
	var n int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM carts WHERE user_id = $1", userID).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}
