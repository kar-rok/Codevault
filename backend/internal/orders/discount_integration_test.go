//go:build integration

package orders_test

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	ordersv1 "github.com/Trol/Codevault/backend/gen/codevault/orders/v1"
	"github.com/Trol/Codevault/backend/internal/orders"
	"github.com/Trol/Codevault/backend/internal/testdb"
	"github.com/Trol/Codevault/backend/internal/wallet"
)

func priceAt(cents int32) orders.PriceFunc {
	return func(_ context.Context, lines []orders.Line) ([]int32, error) {
		prices := make([]int32, len(lines))
		for i := range prices {
			prices[i] = cents
		}
		return prices, nil
	}
}

var oneWitcher = []orders.Line{{Slug: witcher, Vendor: "GameNest", Qty: 1}}

// codeOrder holds one witcher key and creates an order with code at unit cents.
func codeOrder(t *testing.T, f fixture, method orders.Method, email, userID, code string, unit int32) orders.Created {
	t.Helper()
	ctx := context.Background()
	hold, _, err := f.store.Hold(ctx, "", oneWitcher)
	if err != nil {
		t.Fatal(err)
	}
	c, err := f.store.CreateOrder(ctx, orders.NewOrder{
		HoldID: hold, Lines: oneWitcher, Method: method, Email: email, UserID: userID, DiscountCode: code,
	}, priceAt(unit))
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func quote(t *testing.T, f fixture, code, email string, unit int32) orders.Quote {
	t.Helper()
	q, err := f.store.QuoteDiscount(context.Background(), code, oneWitcher, email, priceAt(unit))
	if err != nil {
		t.Fatal(err)
	}
	return q
}

func TestQuoteDiscountReasons(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	if _, err := f.pool.Exec(ctx, `INSERT INTO sales (kind, code, discount_kind, discount_value, starts_at, ends_at)
		VALUES ('code', 'OLD5', 'amount_off', 500, now() - interval '10 days', now() - interval '1 day')`); err != nil {
		t.Fatal(err)
	}
	if q := quote(t, f, "welcome10", "", 2000); q != (orders.Quote{DiscountCents: 200, SubtotalCents: 2000, MinPurchaseCents: 2000}) {
		t.Fatalf("welcome10 = %+v", q)
	}
	for _, c := range []struct {
		code   string
		unit   int32
		reason string
	}{
		{"WELCOME10", 1999, "min_purchase"},
		{"NOPE", 5000, "unknown"},
		{"OLD5", 5000, "expired"},
	} {
		if q := quote(t, f, c.code, "", c.unit); q.Reason != c.reason || q.DiscountCents != 0 || q.SubtotalCents != c.unit {
			t.Errorf("%s at %d = %+v, want %s", c.code, c.unit, q, c.reason)
		}
	}

	// Only a fulfilled order uses the code up.
	pending := codeOrder(t, f, "bank-seb", "pending@example.com", "", "WELCOME10", 2000)
	declined := codeOrder(t, f, "bank-seb", "declined@example.com", "", "WELCOME10", 2000)
	if err := f.store.Settle(ctx, declined.OrderID, false, false); err != nil {
		t.Fatal(err)
	}
	for _, email := range []string{"pending@example.com", "declined@example.com"} {
		if q := quote(t, f, "WELCOME10", email, 2000); q.Reason != "" {
			t.Errorf("%s = %+v, want the code to apply", email, q)
		}
	}
	if err := f.store.Settle(ctx, pending.OrderID, true, false); err != nil {
		t.Fatal(err)
	}
	if q := quote(t, f, "Welcome10", "Pending@Example.com", 2000); q.Reason != "used" {
		t.Errorf("after fulfilment = %+v, want used", q)
	}
	if q := quote(t, f, "WELCOME10", "other@example.com", 2000); q.Reason != "" {
		t.Errorf("another email = %+v, want the code to apply", q)
	}
}

func TestCreateOrderAppliesDiscount(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	c := codeOrder(t, f, orders.MethodStripe, "a@b.c", "", "welcome10", 2000)
	var (
		code                      string
		sub, discount, fee, total int32
	)
	if err := f.pool.QueryRow(ctx, `SELECT discount_code, subtotal_cents, discount_cents, fee_cents, total_cents
		FROM orders WHERE public_id = $1`, c.OrderID).Scan(&code, &sub, &discount, &fee, &total); err != nil {
		t.Fatal(err)
	}
	// Stripe fee on the discounted 1800: 4% + 30.
	if code != "WELCOME10" || sub != 2000 || discount != 200 || fee != 102 || total != 1902 {
		t.Fatalf("stored %s %d %d %d %d", code, sub, discount, fee, total)
	}
	view, err := f.store.OrderByToken(ctx, c.AccessToken)
	if err != nil || view.DiscountCode != "WELCOME10" || view.Discount != 200 || view.Total != 1902 {
		t.Fatalf("view %+v, %v", view, err)
	}

	refused := codeOrder(t, f, orders.MethodStripe, "a@b.c", "", "WELCOME10", 1500)
	if refused.OrderID != "" || refused.DiscountReason != "min_purchase" {
		t.Fatalf("under the minimum = %+v", refused)
	}

	creditWallet(t, f.pool, alice, 5000)
	w := codeOrder(t, f, orders.MethodWallet, "alice@example.com", alice, "WELCOME10", 2000)
	if err := f.store.PayWithWallet(ctx, w.OrderID, alice); err != nil {
		t.Fatal(err)
	}
	want := 5000 - 1800 + wallet.CashbackCents(1800)
	if got := walletBalance(t, f.pool, alice); got != want {
		t.Fatalf("wallet balance %d, want %d", got, want)
	}
}

// Two tabs redeem WELCOME10 for one email: both orders exist, but only one
// may be fulfilled with the code.
func TestDiscountCodeOnceConcurrentOrders(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	a := codeOrder(t, f, "bank-seb", "tabs@example.com", "", "WELCOME10", 2000)
	b := codeOrder(t, f, "bank-seb", "TABS@example.com", "", "WELCOME10", 2000)
	if a.OrderID == "" || b.OrderID == "" {
		t.Fatalf("orders %+v %+v", a, b)
	}
	var wg sync.WaitGroup
	errs := make([]error, 2)
	for i, id := range []string{a.OrderID, b.OrderID} {
		wg.Go(func() { errs[i] = f.store.Settle(ctx, id, true, false) })
	}
	wg.Wait()
	fulfilled := 0
	for i, id := range []string{a.OrderID, b.OrderID} {
		switch s := orderStatus(t, f, id); s {
		case "fulfilled":
			fulfilled++
			if errs[i] != nil {
				t.Errorf("fulfilled settle returned %v", errs[i])
			}
		case "declined":
			if !errors.Is(errs[i], orders.ErrConflict) || !errors.Is(errs[i], orders.ErrCodeUsed) {
				t.Errorf("declined settle returned %v, want ErrConflict and ErrCodeUsed", errs[i])
			}
		default:
			t.Errorf("order %s is %s", id, s)
		}
	}
	if fulfilled != 1 {
		t.Fatalf("%d orders fulfilled with the code, want 1", fulfilled)
	}

	// Paid through Stripe after the code was used: no keys, refunded.
	c := codeOrder(t, f, orders.MethodStripe, "late@example.com", "", "WELCOME10", 2000)
	d := codeOrder(t, f, orders.MethodStripe, "late@example.com", "", "WELCOME10", 2000)
	for i, o := range []orders.Created{c, d} {
		intent := []string{"pi_tabone", "pi_tabtwo"}[i]
		if err := f.store.AttachPaymentIntent(ctx, o.OrderID, intent); err != nil {
			t.Fatal(err)
		}
	}
	first, err := f.store.SettleStripeOrder(ctx, "pi_tabone", "")
	if err != nil || first.Outcome != orders.StripeFulfilled {
		t.Fatalf("first stripe settle %+v, %v", first, err)
	}
	second, err := f.store.SettleStripeOrder(ctx, "pi_tabtwo", "")
	if err != nil || second.Outcome != orders.StripeNeedsRefund {
		t.Fatalf("second stripe settle %+v, %v", second, err)
	}

	// Wallet: the second payment is refused before any money moves.
	creditWallet(t, f.pool, alice, 5000)
	e := codeOrder(t, f, orders.MethodWallet, "wallet@example.com", alice, "WELCOME10", 2000)
	g := codeOrder(t, f, orders.MethodWallet, "wallet@example.com", alice, "WELCOME10", 2000)
	if err := f.store.PayWithWallet(ctx, e.OrderID, alice); err != nil {
		t.Fatal(err)
	}
	before := walletBalance(t, f.pool, alice)
	if err := f.store.PayWithWallet(ctx, g.OrderID, alice); !errors.Is(err, orders.ErrCodeUsed) {
		t.Fatalf("second wallet payment = %v, want ErrConflict", err)
	}
	if after := walletBalance(t, f.pool, alice); after != before {
		t.Fatalf("refused wallet payment moved %d", after-before)
	}
	if s := orderStatus(t, f, g.OrderID); s != "declined" {
		t.Fatalf("refused wallet order is %s", s)
	}
}

// A discounted wallet order with every key returned gives back no more than was paid.
func TestDiscountedWalletReturnsNeverExceedPaid(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	creditWallet(t, f.pool, alice, 10000)
	lines := []orders.Line{{Slug: witcher, Vendor: "GameNest", Qty: 3}}
	hold, _, err := f.store.Hold(ctx, "", lines)
	if err != nil {
		t.Fatal(err)
	}
	c, err := f.store.CreateOrder(ctx, orders.NewOrder{
		HoldID: hold, Lines: lines, Method: orders.MethodWallet, Email: "a@b.c", UserID: alice, DiscountCode: "WELCOME10",
	}, priceAt(667))
	if err != nil || c.OrderID == "" {
		t.Fatalf("create %+v, %v", c, err)
	}
	if err := f.store.PayWithWallet(ctx, c.OrderID, alice); err != nil {
		t.Fatal(err)
	}
	view, err := f.store.OrderByToken(ctx, c.AccessToken)
	if err != nil {
		t.Fatal(err)
	}
	var refunded int32
	for _, k := range view.Keys {
		res, err := f.store.ReturnKey(ctx, k.ID, orders.Owner{UserID: alice})
		if err != nil {
			t.Fatal(err)
		}
		refunded += res.Key.RefundCents
	}
	if paid := view.Total - view.Fee; refunded > paid || refunded == 0 {
		t.Fatalf("returned %d of %d paid", refunded, paid)
	}
	if got := walletRows(t, f.pool, alice, wallet.KindRefund); len(got) != 3 {
		t.Fatalf("refund rows %v", got)
	}
}

// A signed-in caller is quoted against their account email, whatever they type.
func TestQuoteDiscountUsesSessionEmail(t *testing.T) {
	pool := testdb.Pool(t, testdb.Start(t))
	c := testdb.OrdersClient(t, pool)
	ctx := context.Background()
	aliceCtx := testdb.WithSession(ctx, testdb.NewSession(t, pool, alice, time.Hour))
	var email string
	if err := pool.QueryRow(ctx, "SELECT email FROM users WHERE id = $1", alice).Scan(&email); err != nil {
		t.Fatal(err)
	}
	lines := []*ordersv1.CartLine{{Slug: witcher, Vendor: "GameNest", Qty: 1}}
	hold, err := c.HoldCart(aliceCtx, &ordersv1.HoldCartRequest{Lines: lines})
	if err != nil {
		t.Fatal(err)
	}
	// The typed email is ignored for a signed-in buyer: the order takes the account's.
	created, err := c.CreateOrder(aliceCtx, &ordersv1.CreateOrderRequest{
		HoldId: hold.HoldId, Lines: lines, Method: "bank-seb", Email: "shown@example.com", DiscountCode: "welcome10",
	})
	if err != nil || created.OrderId == "" {
		t.Fatalf("create = %+v, %v", created, err)
	}
	if _, err := c.SettleOrder(aliceCtx, &ordersv1.SettleOrderRequest{OrderId: created.OrderId, Approve: true}); err != nil {
		t.Fatal(err)
	}
	got, err := c.GetOrder(aliceCtx, &ordersv1.GetOrderRequest{OrderId: created.OrderId, Owner: &ordersv1.Owner{}})
	if err != nil || got.Order.Email != email || got.Order.DiscountCode != "WELCOME10" || got.Order.DiscountCents != got.Order.SubtotalCents/10 {
		t.Fatalf("order = %+v, %v", got.GetOrder(), err)
	}

	req := &ordersv1.QuoteDiscountRequest{Code: "WELCOME10", Lines: lines, Email: "someone@example.com"}
	if q, err := c.QuoteDiscount(aliceCtx, req); err != nil || q.Reason != "used" || q.MinPurchaseCents != 2000 {
		t.Fatalf("signed-in quote = %+v, %v", q, err)
	}
	if q, err := c.QuoteDiscount(ctx, req); err != nil || q.Reason != "" || q.DiscountCents == 0 {
		t.Fatalf("guest quote = %+v, %v", q, err)
	}
}
