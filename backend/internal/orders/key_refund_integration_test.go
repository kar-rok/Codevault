//go:build integration

package orders_test

import (
	"context"
	"errors"
	"slices"
	"testing"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	ordersv1 "github.com/Trol/Codevault/backend/gen/codevault/orders/v1"
	"github.com/Trol/Codevault/backend/internal/orders"
	"github.com/Trol/Codevault/backend/internal/testdb"
	"github.com/Trol/Codevault/backend/internal/wallet"
)

// paidKey is one key of a fulfilled order and the proof that owns it.
type paidKey struct {
	id, orderID, intent string
	owner               orders.Owner
}

func onlyKey(t *testing.T, f fixture, token string) string {
	t.Helper()
	view, err := f.store.OrderByToken(context.Background(), token)
	if err != nil || len(view.Keys) != 1 {
		t.Fatalf("view %+v, %v", view, err)
	}
	return view.Keys[0].ID
}

func walletPaidKey(t *testing.T, f fixture) paidKey {
	t.Helper()
	creditWallet(t, f.pool, alice, 1000)
	_, c := newUserOrder(t, f, 1, orders.MethodWallet, alice)
	if err := f.store.PayWithWallet(context.Background(), c.OrderID, alice); err != nil {
		t.Fatal(err)
	}
	return paidKey{id: onlyKey(t, f, c.AccessToken), orderID: c.OrderID, owner: orders.Owner{UserID: alice}}
}

// stripePaidKey pays through a succeeded PaymentIntent; userID "" is a guest.
func stripePaidKey(t *testing.T, f fixture, userID, intent string) paidKey {
	t.Helper()
	ctx := context.Background()
	_, c := newUserOrder(t, f, 1, orders.MethodStripe, userID)
	if err := f.store.AttachPaymentIntent(ctx, c.OrderID, intent); err != nil {
		t.Fatal(err)
	}
	if _, err := f.store.SettleStripeOrder(ctx, intent, "evt_"+intent); err != nil {
		t.Fatal(err)
	}
	owner := orders.Owner{UserID: userID}
	if userID == "" {
		owner = orders.Owner{Token: c.AccessToken}
	}
	return paidKey{id: onlyKey(t, f, c.AccessToken), orderID: c.OrderID, intent: intent, owner: owner}
}

func bankPaidKey(t *testing.T, f fixture) paidKey {
	t.Helper()
	_, c := newUserOrder(t, f, 1, "bank-seb", alice)
	if err := f.store.Settle(context.Background(), c.OrderID, true, false); err != nil {
		t.Fatal(err)
	}
	return paidKey{id: onlyKey(t, f, c.AccessToken), orderID: c.OrderID, owner: orders.Owner{UserID: alice}}
}

func keyIn(t *testing.T, keys []orders.KeyView, id string) orders.KeyView {
	t.Helper()
	for _, k := range keys {
		if k.ID == id {
			return k
		}
	}
	t.Fatalf("key %s not listed", id)
	return orders.KeyView{}
}

// The amount a return gives back is the same in GetOrder, ListKeys and ReturnKey.
func TestKeyRefundAmountsPerOrderKind(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	cases := []struct {
		name  string
		key   paidKey
		cents int32
		to    string
	}{
		{"wallet", walletPaidKey(t, f), 980, "wallet"},
		{"account stripe", stripePaidKey(t, f, alice, "pi_account1"), 980, "wallet"},
		{"guest stripe", stripePaidKey(t, f, "", "pi_guest1"), 1000, "card"},
		{"mock bank", bankPaidKey(t, f), 0, ""},
	}
	for _, c := range cases {
		order, err := f.store.GetOrder(ctx, c.key.orderID, c.key.owner)
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		k := keyIn(t, order.Keys, c.key.id)
		if k.RefundCents != c.cents || k.RefundTo != c.to || k.RefundOwed {
			t.Fatalf("%s: GetOrder key %+v, want %d to %q", c.name, k, c.cents, c.to)
		}
		if c.key.owner.UserID != "" {
			listed, err := f.store.ListKeys(ctx, alice)
			if err != nil {
				t.Fatal(err)
			}
			if l := keyIn(t, listed, c.key.id); l.RefundCents != c.cents || l.RefundTo != c.to {
				t.Fatalf("%s: ListKeys key %+v", c.name, l)
			}
		}
		res, err := f.store.ReturnKey(ctx, c.key.id, c.key.owner)
		if err != nil {
			t.Fatalf("%s: return: %v", c.name, err)
		}
		if res.Key.RefundCents != c.cents || res.Key.RefundTo != c.to || res.Key.State != "refunded" {
			t.Fatalf("%s: returned key %+v", c.name, res.Key)
		}
		wantCard, wantIntent := int32(0), ""
		if c.to == "card" {
			wantCard, wantIntent = c.cents, c.key.intent
		}
		if res.StripeRefundCents != wantCard || res.PaymentIntentID != wantIntent || res.Key.RefundOwed != (c.to == "card") {
			t.Fatalf("%s: result %+v", c.name, res)
		}
	}
	// Wallet credits: the wallet key and the account Stripe key only.
	if rows := walletRows(t, f.pool, alice, wallet.KindRefund); !slices.Equal(rows, []int64{980, 980}) {
		t.Fatalf("refund rows %v, want [980 980]", rows)
	}

	// Over gRPC: the response carries the card refund and the key's fields.
	guest := stripePaidKey(t, f, "", "pi_guest2")
	client := testdb.OrdersClient(t, f.pool)
	resp, err := client.ReturnKey(ctx, &ordersv1.ReturnKeyRequest{KeyId: guest.id, Owner: &ordersv1.Owner{Token: guest.owner.Token}})
	if err != nil {
		t.Fatal(err)
	}
	k := resp.GetKey()
	if resp.GetStripeRefundCents() != 1000 || resp.GetPaymentIntentId() != "pi_guest2" ||
		k.GetRefundCents() != 1000 || k.GetRefundTo() != "card" || !k.GetRefundOwed() {
		t.Fatalf("response %+v", resp)
	}
}

func TestReturnKeyTwiceIsConflictUnlessCardRefundOwed(t *testing.T) {
	f := setup(t)
	ctx := context.Background()

	w := walletPaidKey(t, f)
	if _, err := f.store.ReturnKey(ctx, w.id, w.owner); err != nil {
		t.Fatal(err)
	}
	if _, err := f.store.ReturnKey(ctx, w.id, w.owner); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("wallet key second return: %v, want ErrConflict", err)
	}
	if rows := walletRows(t, f.pool, alice, wallet.KindRefund); len(rows) != 1 {
		t.Fatalf("refund rows %v, want one", rows)
	}

	b := bankPaidKey(t, f)
	if _, err := f.store.ReturnKey(ctx, b.id, b.owner); err != nil {
		t.Fatal(err)
	}
	if _, err := f.store.ReturnKey(ctx, b.id, b.owner); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("bank key second return: %v, want ErrConflict", err)
	}

	g := stripePaidKey(t, f, "", "pi_twice")
	first, err := f.store.ReturnKey(ctx, g.id, g.owner)
	if err != nil {
		t.Fatal(err)
	}
	again, err := f.store.ReturnKey(ctx, g.id, g.owner)
	if err != nil {
		t.Fatalf("retry while the card refund is owed: %v", err)
	}
	if again.StripeRefundCents != first.StripeRefundCents || again.PaymentIntentID != "pi_twice" || !again.Key.RefundOwed {
		t.Fatalf("retry %+v, first %+v", again, first)
	}
	if _, err := f.store.RecordKeyRefund(ctx, g.id, g.owner, "re_twice"); err != nil {
		t.Fatal(err)
	}
	if _, err := f.store.ReturnKey(ctx, g.id, g.owner); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("return after the refund was recorded: %v, want ErrConflict", err)
	}
}

func TestRecordKeyRefundOnceAndOwnerOnly(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	g := stripePaidKey(t, f, "", "pi_record")

	if _, err := f.store.RecordKeyRefund(ctx, g.id, g.owner, "re_A"); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("record before the return: %v, want ErrConflict", err)
	}
	if _, err := f.store.ReturnKey(ctx, g.id, g.owner); err != nil {
		t.Fatal(err)
	}
	for _, o := range []orders.Owner{{UserID: "bob"}, {}, {OrderID: "o-000000000000"}} {
		if _, err := f.store.RecordKeyRefund(ctx, g.id, o, "re_A"); !errors.Is(err, orders.ErrNotFound) {
			t.Fatalf("record as %+v: %v, want ErrNotFound", o, err)
		}
	}
	k, err := f.store.RecordKeyRefund(ctx, g.id, g.owner, "re_A")
	if err != nil {
		t.Fatal(err)
	}
	if k.RefundOwed || k.RefundTo != "card" || k.RefundCents != 1000 {
		t.Fatalf("recorded key %+v", k)
	}
	if _, err := f.store.RecordKeyRefund(ctx, g.id, g.owner, "re_A"); err != nil {
		t.Fatalf("same id again: %v", err)
	}
	if _, err := f.store.RecordKeyRefund(ctx, g.id, g.owner, "re_B"); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("a second id: %v, want ErrConflict", err)
	}
	var stored string
	if err := f.pool.QueryRow(ctx, `SELECT stripe_refund_id FROM keys WHERE public_id = $1`, g.id).Scan(&stored); err != nil || stored != "re_A" {
		t.Fatalf("stored %q, %v", stored, err)
	}

	w := walletPaidKey(t, f)
	if _, err := f.store.ReturnKey(ctx, w.id, w.owner); err != nil {
		t.Fatal(err)
	}
	if _, err := f.store.RecordKeyRefund(ctx, w.id, w.owner, "re_C"); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("record on a wallet key: %v, want ErrConflict", err)
	}

	// Over gRPC the refund id is validated before any query runs.
	client := testdb.OrdersClient(t, f.pool)
	_, err = client.RecordKeyRefund(ctx, &ordersv1.RecordKeyRefundRequest{
		KeyId: g.id, Owner: &ordersv1.Owner{Token: g.owner.Token}, RefundId: "re_x'; DROP TABLE keys;--",
	})
	if status.Code(err) != codes.InvalidArgument {
		t.Fatalf("hostile refund id: %v", err)
	}
	resp, err := client.RecordKeyRefund(ctx, &ordersv1.RecordKeyRefundRequest{
		KeyId: g.id, Owner: &ordersv1.Owner{Token: g.owner.Token}, RefundId: "re_A",
	})
	if err != nil || resp.GetKey().GetRefundOwed() {
		t.Fatalf("record over grpc: %+v, %v", resp, err)
	}
}
