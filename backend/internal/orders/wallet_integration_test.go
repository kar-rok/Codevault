//go:build integration

package orders_test

import (
	"context"
	"errors"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	ordersv1 "github.com/Trol/Codevault/backend/gen/codevault/orders/v1"
	"github.com/Trol/Codevault/backend/internal/orders"
	"github.com/Trol/Codevault/backend/internal/testdb"
	"github.com/Trol/Codevault/backend/internal/wallet"
)

const alice = "alice"

// newUserOrder creates an incomplete order for qty witcher keys at 1000 each.
func newUserOrder(t *testing.T, f fixture, qty int32, method orders.Method, userID string) (string, orders.Created) {
	t.Helper()
	ctx := context.Background()
	lines := []orders.Line{{Slug: witcher, Vendor: "GameNest", Qty: qty}}
	hold, _, err := f.store.Hold(ctx, "", lines)
	if err != nil {
		t.Fatal(err)
	}
	c, err := f.store.CreateOrder(ctx, orders.NewOrder{HoldID: hold, Lines: lines, Method: method, Email: "a@b.c", UserID: userID}, flatPrice)
	if err != nil || c.OrderID == "" {
		t.Fatalf("create %+v, %v", c, err)
	}
	return hold, c
}

func inTx(t *testing.T, pool *pgxpool.Pool, fn func(tx pgx.Tx) error) {
	t.Helper()
	ctx := context.Background()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if err := fn(tx); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
}

func creditWallet(t *testing.T, pool *pgxpool.Pool, userID string, cents int64) {
	t.Helper()
	inTx(t, pool, func(tx pgx.Tx) error {
		return wallet.Credit(context.Background(), tx, userID, wallet.KindRedeem, cents, "")
	})
}

func walletBalance(t *testing.T, pool *pgxpool.Pool, userID string) int64 {
	t.Helper()
	var b int64
	if err := pool.QueryRow(context.Background(), `SELECT COALESCE(sum(amount_cents), 0)::bigint FROM wallet_transactions WHERE user_id = $1`, userID).Scan(&b); err != nil {
		t.Fatal(err)
	}
	return b
}

func walletRows(t *testing.T, pool *pgxpool.Pool, userID string, kind wallet.Kind) []int64 {
	t.Helper()
	rows, err := pool.Query(context.Background(), `SELECT amount_cents::bigint FROM wallet_transactions WHERE user_id = $1 AND kind::text = $2 ORDER BY created_at`, userID, string(kind))
	if err != nil {
		t.Fatal(err)
	}
	out, err := pgx.CollectRows(rows, pgx.RowTo[int64])
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestAttachPaymentIntentExtendsHold(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	hold, c := newUserOrder(t, f, 1, orders.MethodStripe, "")
	if err := f.store.AttachPaymentIntent(ctx, c.OrderID, "pi_attach1"); err != nil {
		t.Fatal(err)
	}
	var expires time.Time
	if err := f.pool.QueryRow(ctx, `SELECT expires_at FROM holds WHERE public_id = $1`, hold).Scan(&expires); err != nil {
		t.Fatal(err)
	}
	if want := f.clock.now().Add(orders.StripeHoldTTL - time.Second); expires.Before(want) {
		t.Fatalf("hold expires %v, want after %v", expires, want)
	}
	view, err := f.store.OrderByToken(ctx, c.AccessToken)
	if err != nil || view.PaymentIntentID != "pi_attach1" {
		t.Fatalf("view %+v, %v", view, err)
	}
	if err := f.store.AttachPaymentIntent(ctx, c.OrderID, "pi_attach1"); err != nil {
		t.Fatalf("same intent again: %v", err)
	}
	if err := f.store.AttachPaymentIntent(ctx, c.OrderID, "pi_other"); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("second intent: %v, want ErrConflict", err)
	}
	if err := f.store.AttachPaymentIntent(ctx, "o-000000000000", "pi_x"); !errors.Is(err, orders.ErrNotFound) {
		t.Fatalf("missing order: %v", err)
	}
	_, bank := newUserOrder(t, f, 1, "bank-seb", "")
	if err := f.store.AttachPaymentIntent(ctx, bank.OrderID, "pi_bank"); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("bank order: %v, want ErrConflict", err)
	}
	if _, err := f.store.SettleStripeOrder(ctx, "pi_attach1", "evt_attach"); err != nil {
		t.Fatal(err)
	}
	_, other := newUserOrder(t, f, 1, orders.MethodStripe, "")
	if err := f.store.AttachPaymentIntent(ctx, other.OrderID, "pi_attach1"); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("intent of another order: %v, want ErrConflict", err)
	}
	if err := f.store.AttachPaymentIntent(ctx, c.OrderID, "pi_attach1"); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("fulfilled order: %v, want ErrConflict", err)
	}
}

func settleConcurrently(t *testing.T, f fixture, pi string, events ...string) []orders.StripeOutcome {
	t.Helper()
	var (
		wg  sync.WaitGroup
		mu  sync.Mutex
		got []orders.StripeOutcome
	)
	for _, evt := range events {
		wg.Go(func() {
			res, err := f.store.SettleStripeOrder(context.Background(), pi, evt)
			if err != nil {
				t.Error(err)
				return
			}
			mu.Lock()
			got = append(got, res.Outcome)
			mu.Unlock()
		})
	}
	wg.Wait()
	slices.Sort(got)
	return got
}

func TestSettleStripeOrderConcurrentEventsFulfilOnce(t *testing.T) {
	f := setup(t)
	_, c := newUserOrder(t, f, 1, orders.MethodStripe, alice)
	if err := f.store.AttachPaymentIntent(context.Background(), c.OrderID, "pi_race"); err != nil {
		t.Fatal(err)
	}
	got := settleConcurrently(t, f, "pi_race", "evt_a", "evt_b")
	if want := []orders.StripeOutcome{orders.StripeFulfilled, orders.StripeAlreadyFulfilled}; !slices.Equal(got, want) {
		t.Fatalf("outcomes %v, want %v", got, want)
	}
	if s := orderStatus(t, f, c.OrderID); s != "fulfilled" {
		t.Fatalf("status %s", s)
	}
	// 1000 + 4% + 30 = 1070; 2% cashback rounded down.
	if rows := walletRows(t, f.pool, alice, wallet.KindCashback); !slices.Equal(rows, []int64{wallet.CashbackCents(1070)}) {
		t.Fatalf("cashback rows %v", rows)
	}
}

func TestSettleStripeOrderSameEventTwice(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	_, c := newUserOrder(t, f, 1, orders.MethodStripe, alice)
	if err := f.store.AttachPaymentIntent(ctx, c.OrderID, "pi_dup"); err != nil {
		t.Fatal(err)
	}
	got := settleConcurrently(t, f, "pi_dup", "evt_same", "evt_same")
	if want := []orders.StripeOutcome{orders.StripeFulfilled, orders.StripeDuplicateEvent}; !slices.Equal(got, want) {
		t.Fatalf("outcomes %v, want %v", got, want)
	}
	res, err := f.store.SettleStripeOrder(ctx, "pi_dup", "evt_same")
	if err != nil || res.Outcome != orders.StripeDuplicateEvent || res.OrderID != c.OrderID {
		t.Fatalf("third %+v, %v", res, err)
	}
	if rows := walletRows(t, f.pool, alice, wallet.KindCashback); len(rows) != 1 {
		t.Fatalf("cashback rows %v", rows)
	}
	if _, err := f.store.SettleStripeOrder(ctx, "pi_unknown", "evt_x"); !errors.Is(err, orders.ErrNotFound) {
		t.Fatalf("unknown intent: %v", err)
	}
}

func TestSettleStripeOrderSupersededNeedsRefund(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	hold, first := newUserOrder(t, f, 1, orders.MethodStripe, alice)
	if err := f.store.AttachPaymentIntent(ctx, first.OrderID, "pi_old"); err != nil {
		t.Fatal(err)
	}
	lines := []orders.Line{{Slug: witcher, Vendor: "GameNest", Qty: 1}}
	if _, err := f.store.CreateOrder(ctx, orders.NewOrder{HoldID: hold, Lines: lines, Method: orders.MethodStripe, Email: "a@b.c", UserID: alice}, flatPrice); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		// The event is not recorded, so Stripe's retry refunds again if the first refund call failed.
		res, err := f.store.SettleStripeOrder(ctx, "pi_old", "evt_old")
		if err != nil || res.Outcome != orders.StripeNeedsRefund || res.OrderID != first.OrderID {
			t.Fatalf("settle %+v, %v", res, err)
		}
	}
	if s := orderStatus(t, f, first.OrderID); s != "paid_unfulfilled" {
		t.Fatalf("status %s", s)
	}
	if rows := walletRows(t, f.pool, alice, wallet.KindCashback); len(rows) != 0 {
		t.Fatalf("cashback for an unfulfilled order: %v", rows)
	}
}

func TestSettleStripeOrderLostHoldNeedsRefund(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	_, c := newUserOrder(t, f, 5, orders.MethodStripe, "")
	if err := f.store.AttachPaymentIntent(ctx, c.OrderID, "pi_lost"); err != nil {
		t.Fatal(err)
	}
	f.clock.advance(orders.StripeHoldTTL + time.Minute)
	if _, short, err := f.store.Hold(ctx, "", []orders.Line{{Slug: witcher, Vendor: "GameNest", Qty: 2}}); err != nil || len(short) != 0 {
		t.Fatalf("other buyer short %v, %v", short, err)
	}
	res, err := f.store.SettleStripeOrder(ctx, "pi_lost", "evt_lost")
	if err != nil || res.Outcome != orders.StripeNeedsRefund {
		t.Fatalf("settle %+v, %v", res, err)
	}
	if s := orderStatus(t, f, c.OrderID); s != "paid_unfulfilled" {
		t.Fatalf("status %s", s)
	}
	var keys int
	if err := f.pool.QueryRow(ctx, `SELECT count(*) FROM keys`).Scan(&keys); err != nil || keys != 0 {
		t.Fatalf("keys %d, %v", keys, err)
	}
	if got := countAvailable(t, f.pool, witcher, "GameNest"); got != 3 {
		t.Fatalf("available %d, want 3 (the dead order's leftovers released)", got)
	}
}

func TestPayWithWallet(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	creditWallet(t, f.pool, alice, 100)
	_, c := newUserOrder(t, f, 1, orders.MethodWallet, alice)

	if err := f.store.PayWithWallet(ctx, c.OrderID, alice); !errors.Is(err, orders.ErrInsufficient) {
		t.Fatalf("short balance: %v, want ErrInsufficient", err)
	}
	if s := orderStatus(t, f, c.OrderID); s != "incomplete" {
		t.Fatalf("status %s", s)
	}
	creditWallet(t, f.pool, alice, 900)
	if err := f.store.PayWithWallet(ctx, c.OrderID, "bob"); !errors.Is(err, orders.ErrNotFound) {
		t.Fatalf("someone else's order: %v", err)
	}
	if err := f.store.PayWithWallet(ctx, c.OrderID, alice); err != nil {
		t.Fatal(err)
	}
	if s := orderStatus(t, f, c.OrderID); s != "fulfilled" {
		t.Fatalf("status %s", s)
	}
	if b := walletBalance(t, f.pool, alice); b != 20 {
		t.Fatalf("balance %d, want 20 (1000 - 1000 + 2%% cashback)", b)
	}
	if err := f.store.PayWithWallet(ctx, c.OrderID, alice); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("pay twice: %v", err)
	}
	_, card := newUserOrder(t, f, 1, orders.MethodStripe, alice)
	if err := f.store.PayWithWallet(ctx, card.OrderID, alice); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("stripe order paid from wallet: %v", err)
	}
}

func TestReturnThenRebuyCannotGrowBalance(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	creditWallet(t, f.pool, alice, 1000)
	_, c := newUserOrder(t, f, 1, orders.MethodWallet, alice)
	if err := f.store.PayWithWallet(ctx, c.OrderID, alice); err != nil {
		t.Fatal(err)
	}
	view, err := f.store.OrderByToken(ctx, c.AccessToken)
	if err != nil || len(view.Keys) != 1 {
		t.Fatalf("view %+v, %v", view, err)
	}
	if _, err := f.store.ReturnKey(ctx, view.Keys[0].ID, orders.Owner{UserID: alice}); err != nil {
		t.Fatal(err)
	}
	if rows := walletRows(t, f.pool, alice, wallet.KindRefund); !slices.Equal(rows, []int64{980}) {
		t.Fatalf("refund rows %v, want [980]", rows)
	}
	if b := walletBalance(t, f.pool, alice); b != 1000 {
		t.Fatalf("balance %d, want 1000", b)
	}
	_, guest := newUserOrder(t, f, 1, "bank-seb", "")
	if err := f.store.Settle(ctx, guest.OrderID, true, false); err != nil {
		t.Fatal(err)
	}
	gv, err := f.store.OrderByToken(ctx, guest.AccessToken)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.store.ReturnKey(ctx, gv.Keys[0].ID, orders.Owner{Token: guest.AccessToken}); err != nil {
		t.Fatal(err)
	}
	var rows int
	if err := f.pool.QueryRow(ctx, `SELECT count(*) FROM wallet_transactions WHERE order_id = $1`, guest.OrderID).Scan(&rows); err != nil || rows != 0 {
		t.Fatalf("guest order wallet rows %d, %v", rows, err)
	}
}

// A mock bank takes no money, so its orders earn no cashback and a returned
// key goes back to stock without crediting the wallet.
func TestSettleOrderMockBankMovesNoMoneyAndRefusals(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	_, bank := newUserOrder(t, f, 1, "bank-seb", alice)
	if err := f.store.Settle(ctx, bank.OrderID, true, false); err != nil {
		t.Fatal(err)
	}
	if rows := walletRows(t, f.pool, alice, wallet.KindCashback); len(rows) != 0 {
		t.Fatalf("mock bank earned cashback %v", rows)
	}
	view, err := f.store.OrderByToken(ctx, bank.AccessToken)
	if err != nil || len(view.Keys) != 1 {
		t.Fatalf("view %+v, %v", view, err)
	}
	if _, err := f.store.ReturnKey(ctx, view.Keys[0].ID, orders.Owner{UserID: alice}); err != nil {
		t.Fatal(err)
	}
	if rows := walletRows(t, f.pool, alice, wallet.KindRefund); len(rows) != 0 {
		t.Fatalf("mock bank return credited %v", rows)
	}
	_, w := newUserOrder(t, f, 1, orders.MethodWallet, alice)
	if err := f.store.Settle(ctx, w.OrderID, true, false); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("wallet order approved without debit: %v", err)
	}
	_, s := newUserOrder(t, f, 1, orders.MethodStripe, alice)
	if err := f.store.AttachPaymentIntent(ctx, s.OrderID, "pi_mock"); err != nil {
		t.Fatal(err)
	}
	if err := f.store.Settle(ctx, s.OrderID, true, false); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("stripe order approved without stripe: %v", err)
	}
}

func TestCreditTopUp(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	top := func(pi, evt, user string, cents int32) orders.TopUpOutcome {
		t.Helper()
		got, err := f.store.CreditTopUp(ctx, orders.TopUp{UserID: user, Cents: cents, PaymentIntentID: pi, EventID: evt})
		if err != nil {
			t.Fatalf("top up %s/%s: %v", pi, evt, err)
		}
		return got
	}
	if got := top("pi_top1", "evt_t1", alice, 1000); got != orders.TopUpCredited {
		t.Fatalf("first %v", got)
	}
	if got := top("pi_top1", "evt_t2", alice, 1000); got != orders.TopUpDuplicate {
		t.Fatalf("same intent, new event %v", got)
	}
	if got := top("pi_top1", "", alice, 1000); got != orders.TopUpDuplicate {
		t.Fatalf("return page after webhook %v", got)
	}
	if got := top("pi_top2", "evt_t1", alice, 500); got != orders.TopUpDuplicate {
		t.Fatalf("same event %v", got)
	}
	if got := top("pi_top3", "", alice, 2500); got != orders.TopUpCredited {
		t.Fatalf("return page first %v", got)
	}
	if b := walletBalance(t, f.pool, alice); b != 3500 {
		t.Fatalf("balance %d, want 3500", b)
	}
	for range 2 {
		if got := top("pi_gone", "evt_gone", "nobody", 500); got != orders.TopUpUserGone {
			t.Fatalf("missing user %v", got)
		}
	}
	for _, cents := range []int32{0, 499, 501, 100000} {
		if _, err := f.store.CreditTopUp(ctx, orders.TopUp{UserID: alice, Cents: cents, PaymentIntentID: "pi_bad"}); !errors.Is(err, orders.ErrInvalid) {
			t.Fatalf("cents %d: %v", cents, err)
		}
	}
}

func TestClaimPurchaseEmail(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	_, c := newUserOrder(t, f, 1, "bank-seb", "")
	if _, err := f.store.ClaimPurchaseEmail(ctx, c.OrderID); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("incomplete: %v", err)
	}
	if err := f.store.Settle(ctx, c.OrderID, true, false); err != nil {
		t.Fatal(err)
	}
	claim, err := f.store.ClaimPurchaseEmail(ctx, c.OrderID)
	if err != nil || claim.Already || len(claim.Token) != 43 || claim.Token == c.AccessToken {
		t.Fatalf("claim %+v, %v", claim, err)
	}
	view, err := f.store.OrderByToken(ctx, claim.Token)
	if err != nil || view.ID != c.OrderID {
		t.Fatalf("by email token %+v, %v", view, err)
	}
	if _, err := f.store.OrderByToken(ctx, c.AccessToken); err != nil {
		t.Fatalf("checkout token stops working: %v", err)
	}
	if _, err := f.store.RevealKey(ctx, view.Keys[0].ID, orders.Owner{Token: claim.Token}); err != nil {
		t.Fatalf("reveal with email token: %v", err)
	}
	again, err := f.store.ClaimPurchaseEmail(ctx, c.OrderID)
	if err != nil || !again.Already || again.Token != "" {
		t.Fatalf("second claim %+v, %v", again, err)
	}
	if _, err := f.store.ClaimPurchaseEmail(ctx, "o-000000000000"); !errors.Is(err, orders.ErrNotFound) {
		t.Fatalf("missing: %v", err)
	}
}

func TestReleaseUserKeys(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	_, c := newUserOrder(t, f, 2, "bank-seb", alice)
	if err := f.store.Settle(ctx, c.OrderID, true, false); err != nil {
		t.Fatal(err)
	}
	view, err := f.store.OrderByToken(ctx, c.AccessToken)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.store.RevealKey(ctx, view.Keys[0].ID, orders.Owner{UserID: alice}); err != nil {
		t.Fatal(err)
	}
	before := countAvailable(t, f.pool, witcher, "GameNest")
	inTx(t, f.pool, func(tx pgx.Tx) error { return orders.ReleaseUserKeys(ctx, tx, alice) })
	after, err := f.store.OrderByToken(ctx, c.AccessToken)
	if err != nil {
		t.Fatalf("order kept: %v", err)
	}
	states := map[string]string{}
	for _, k := range after.Keys {
		states[k.ID] = k.State
	}
	if states[view.Keys[0].ID] != "revealed" || states[view.Keys[1].ID] != "refunded" {
		t.Fatalf("states %v", states)
	}
	if got := countAvailable(t, f.pool, witcher, "GameNest"); got != before+1 {
		t.Fatalf("available %d, want %d", got, before+1)
	}
	inTx(t, f.pool, func(tx pgx.Tx) error { return orders.ReleaseUserKeys(ctx, tx, "nobody") })
}

func TestStripeRPCCodes(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	c := testdb.OrdersClient(t, pool)
	aliceCtx := testdb.WithSession(ctx, testdb.NewSession(t, pool, alice, time.Hour))
	bobCtx := testdb.WithSession(ctx, testdb.NewSession(t, pool, "bob", time.Hour))
	lines := []*ordersv1.CartLine{{Slug: witcher, Vendor: "GameNest", Qty: 1}}

	created, err := c.CreateOrder(aliceCtx, &ordersv1.CreateOrderRequest{Lines: lines, Method: "wallet", Email: "a@b.co"})
	if err != nil {
		t.Fatal(err)
	}
	_, err = c.PayWithWallet(aliceCtx, &ordersv1.PayWithWalletRequest{OrderId: created.OrderId})
	if st := status.Convert(err); st.Code() != codes.FailedPrecondition || st.Message() != "insufficient" {
		t.Fatalf("insufficient: %v", err)
	}
	_, err = c.PayWithWallet(ctx, &ordersv1.PayWithWalletRequest{OrderId: created.OrderId})
	wantCode(t, err, codes.Unauthenticated)
	_, err = c.PayWithWallet(bobCtx, &ordersv1.PayWithWalletRequest{OrderId: created.OrderId})
	wantCode(t, err, codes.NotFound)

	stripe, err := c.CreateOrder(ctx, &ordersv1.CreateOrderRequest{Lines: lines, Method: "stripe", Email: "g@b.co"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.AttachPaymentIntent(ctx, &ordersv1.AttachPaymentIntentRequest{OrderId: stripe.OrderId, PaymentIntentId: "pi_rpc"}); err != nil {
		t.Fatal(err)
	}
	got, err := c.GetOrder(ctx, &ordersv1.GetOrderRequest{OrderId: stripe.OrderId, Owner: &ordersv1.Owner{Token: stripe.AccessToken}})
	if err != nil || got.Order.PaymentIntentId != "pi_rpc" {
		t.Fatalf("order %+v, %v", got, err)
	}
	settled, err := c.SettleStripeOrder(ctx, &ordersv1.SettleStripeOrderRequest{PaymentIntentId: "pi_rpc", EventId: "evt_rpc"})
	if err != nil || settled.Outcome != ordersv1.SettleStripeOrderOutcome_SETTLE_STRIPE_ORDER_OUTCOME_FULFILLED || settled.OrderId != stripe.OrderId {
		t.Fatalf("settle %+v, %v", settled, err)
	}
	_, err = c.SettleStripeOrder(ctx, &ordersv1.SettleStripeOrderRequest{PaymentIntentId: "pi_nope"})
	wantCode(t, err, codes.NotFound)
	claim, err := c.ClaimPurchaseEmail(ctx, &ordersv1.ClaimPurchaseEmailRequest{OrderId: stripe.OrderId})
	if err != nil || claim.Already || claim.Token == "" {
		t.Fatalf("claim %+v, %v", claim, err)
	}
	byToken, err := c.GetOrderByToken(ctx, &ordersv1.GetOrderByTokenRequest{Token: claim.Token})
	if err != nil || byToken.Order.Id != stripe.OrderId {
		t.Fatalf("by email token %+v, %v", byToken, err)
	}

	top, err := c.CreditTopUp(ctx, &ordersv1.CreditTopUpRequest{UserId: alice, Cents: 500, PaymentIntentId: "pi_toprpc", EventId: "evt_toprpc"})
	if err != nil || top.Outcome != ordersv1.CreditTopUpOutcome_CREDIT_TOP_UP_OUTCOME_CREDITED {
		t.Fatalf("top up %+v, %v", top, err)
	}
	for _, cents := range []int32{499, 0, -500} {
		_, err = c.CreditTopUp(ctx, &ordersv1.CreditTopUpRequest{UserId: alice, Cents: cents, PaymentIntentId: "pi_toprpc2"})
		wantCode(t, err, codes.InvalidArgument)
	}
}
