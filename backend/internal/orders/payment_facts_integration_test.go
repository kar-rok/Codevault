//go:build integration

package orders_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/Trol/Codevault/backend/internal/orders"
)

type paymentFacts struct {
	status string
	reason *string
	paidAt *time.Time
}

func orderPaymentFacts(t *testing.T, f fixture, id string) paymentFacts {
	t.Helper()
	var pf paymentFacts
	err := f.pool.QueryRow(context.Background(),
		`SELECT status, decline_reason, paid_at FROM orders WHERE public_id = $1`, id).Scan(&pf.status, &pf.reason, &pf.paidAt)
	if err != nil {
		t.Fatal(err)
	}
	return pf
}

// settledStripe attaches intent to order and settles it as the return page would.
func settledStripe(t *testing.T, f fixture, orderID, intent string) {
	t.Helper()
	ctx := context.Background()
	if err := f.store.AttachPaymentIntent(ctx, orderID, intent); err != nil {
		t.Fatal(err)
	}
	if _, err := f.store.SettleStripeOrder(ctx, intent, ""); err != nil {
		t.Fatal(err)
	}
}

func TestOrderPaymentFacts(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	creditWallet(t, f.pool, alice, 10000)
	for i := range 20 {
		addStock(t, f, 1000+i)
	}

	cases := []struct {
		name   string
		order  func(t *testing.T) string
		status string
		reason string
		paid   bool
	}{
		{"wallet fulfilled", func(t *testing.T) string {
			_, c := newUserOrder(t, f, 1, orders.MethodWallet, alice)
			if err := f.store.PayWithWallet(ctx, c.OrderID, alice); err != nil {
				t.Fatal(err)
			}
			return c.OrderID
		}, "fulfilled", "", true},
		{"mock bank approves", func(t *testing.T) string {
			_, c := newOrder(t, f, 1, "bank-seb")
			if err := f.store.Settle(ctx, c.OrderID, true, false); err != nil {
				t.Fatal(err)
			}
			return c.OrderID
		}, "fulfilled", "", true},
		{"mock bank refuses", func(t *testing.T) string {
			_, c := newOrder(t, f, 1, "bank-seb")
			if err := f.store.Settle(ctx, c.OrderID, false, false); err != nil {
				t.Fatal(err)
			}
			return c.OrderID
		}, "declined", "bank_declined", false},
		{"code used meanwhile", func(t *testing.T) string {
			a := codeOrder(t, f, "bank-seb", "facts@example.com", "", "WELCOME10", 2000)
			b := codeOrder(t, f, "bank-seb", "facts@example.com", "", "WELCOME10", 2000)
			if err := f.store.Settle(ctx, a.OrderID, true, false); err != nil {
				t.Fatal(err)
			}
			if err := f.store.Settle(ctx, b.OrderID, true, false); !errors.Is(err, orders.ErrCodeUsed) {
				t.Fatalf("second settle %v, want ErrCodeUsed", err)
			}
			return b.OrderID
		}, "declined", "discount_used", false},
		{"superseded on the same hold", func(t *testing.T) string {
			hold, first := newOrder(t, f, 1, "bank-seb")
			if _, err := f.store.CreateOrder(ctx, orders.NewOrder{HoldID: hold, Lines: oneWitcher, Method: "bank-seb", Email: "a@b.c"}, flatPrice); err != nil {
				t.Fatal(err)
			}
			return first.OrderID
		}, "declined", "superseded", false},
		{"stripe paid without keys", func(t *testing.T) string {
			_, c := newUserOrder(t, f, 1, orders.MethodStripe, "")
			if err := f.store.AttachPaymentIntent(ctx, c.OrderID, "pi_facts_lost"); err != nil {
				t.Fatal(err)
			}
			if _, err := f.pool.Exec(ctx, `UPDATE key_stock SET state = 'available', hold_id = NULL WHERE hold_id = (SELECT hold_id FROM orders WHERE public_id = $1)`, c.OrderID); err != nil {
				t.Fatal(err)
			}
			if _, err := f.store.SettleStripeOrder(ctx, "pi_facts_lost", ""); err != nil {
				t.Fatal(err)
			}
			return c.OrderID
		}, "paid_unfulfilled", "out_of_stock", true},
		{"stripe paid after superseded", func(t *testing.T) string {
			hold, first := newUserOrder(t, f, 1, orders.MethodStripe, "")
			if err := f.store.AttachPaymentIntent(ctx, first.OrderID, "pi_facts_old"); err != nil {
				t.Fatal(err)
			}
			if _, err := f.store.CreateOrder(ctx, orders.NewOrder{HoldID: hold, Lines: oneWitcher, Method: orders.MethodStripe, Email: "a@b.c"}, flatPrice); err != nil {
				t.Fatal(err)
			}
			if _, err := f.store.SettleStripeOrder(ctx, "pi_facts_old", ""); err != nil {
				t.Fatal(err)
			}
			return first.OrderID
		}, "paid_unfulfilled", "out_of_stock", true},
		{"stripe paid with code used", func(t *testing.T) string {
			a := codeOrder(t, f, orders.MethodStripe, "facts-card@example.com", "", "WELCOME10", 2000)
			b := codeOrder(t, f, orders.MethodStripe, "facts-card@example.com", "", "WELCOME10", 2000)
			settledStripe(t, f, a.OrderID, "pi_facts_a")
			settledStripe(t, f, b.OrderID, "pi_facts_b")
			return b.OrderID
		}, "paid_unfulfilled", "discount_used", true},
		{"demo sample order", func(t *testing.T) string {
			var id string
			inTx(t, f.pool, func(tx pgx.Tx) error {
				ok, err := orders.IssueSampleOrder(ctx, tx, alice, "alice@example.com", celeste, false)
				if err != nil || !ok {
					return errors.Join(err, errors.New("no sample order"))
				}
				return tx.QueryRow(ctx, `SELECT public_id FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`, alice).Scan(&id)
			})
			return id
		}, "fulfilled", "", true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			id := tc.order(t)
			got := orderPaymentFacts(t, f, id)
			view, err := f.store.GetOrder(ctx, id, orders.Owner{UserID: alice, OrderID: id})
			if err != nil {
				t.Fatal(err)
			}
			if view.DeclineReason != tc.reason || (view.PaidAt != nil) != tc.paid {
				t.Fatalf("view reason %q paid_at %v", view.DeclineReason, view.PaidAt)
			}
			if got.status != tc.status {
				t.Fatalf("status %s, want %s", got.status, tc.status)
			}
			reason := ""
			if got.reason != nil {
				reason = *got.reason
			}
			if reason != tc.reason || (tc.reason == "") != (got.reason == nil) {
				t.Fatalf("decline_reason %v, want %q", got.reason, tc.reason)
			}
			if !tc.paid {
				if got.paidAt != nil {
					t.Fatalf("paid_at %v on an unpaid order", got.paidAt)
				}
				return
			}
			if got.paidAt == nil || time.Since(*got.paidAt).Abs() > time.Minute {
				t.Fatalf("paid_at %v, want about now", got.paidAt)
			}
		})
	}
}

func TestDeclineReasonCheck(t *testing.T) {
	f := setup(t)
	_, c := newOrder(t, f, 1, "bank-seb")
	_, err := f.pool.Exec(context.Background(), `UPDATE orders SET decline_reason = 'nope' WHERE public_id = $1`, c.OrderID)
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "23514" {
		t.Fatalf("err %v, want check violation", err)
	}
}
