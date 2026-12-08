package orders

import (
	"math/rand/v2"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/Trol/Codevault/backend/internal/wallet"
)

func TestDiscountForRounding(t *testing.T) {
	cases := []struct {
		kind            string
		value, subtotal int32
		want            int32
	}{
		{"percent", 10, 2999, 299},
		{"percent", 10, 2000, 200},
		{"percent", 100, 1234, 1234},
		{"amount_off", 500, 300, 300},
		{"amount_off", 500, 2000, 500},
		{"unknown", 500, 2000, 0},
	}
	for _, c := range cases {
		if got := discountFor(c.kind, c.value, c.subtotal); got != c.want {
			t.Errorf("discountFor(%s, %d, %d) = %d, want %d", c.kind, c.value, c.subtotal, got, c.want)
		}
	}
}

func TestPaidUnit(t *testing.T) {
	if got := paidUnit(1000, 0, 2000); got != 1000 {
		t.Fatalf("no discount: %d", got)
	}
	if got := paidUnit(1000, 200, 2000); got != 900 {
		t.Fatalf("10%% off: %d", got)
	}
	// Three 1-cent keys, 1 cent off: the discount share rounds up so the keys
	// together never give back more than the 2 cents paid.
	if got := paidUnit(1, 1, 3); got != 0 {
		t.Fatalf("rounding: %d", got)
	}
	if got := paidUnit(500, 0, 0); got != 500 {
		t.Fatalf("zero subtotal: %d", got)
	}
}

// Every key of a discounted order returned: what goes back (wallet or card)
// never exceeds what the buyer paid for the keys (the total less the fee).
func TestDiscountedOrderRefundsNeverExceedPaid(t *testing.T) {
	rng := rand.New(rand.NewPCG(1, 2))
	account := pgtype.Text{String: "alice", Valid: true}
	for range 20000 {
		lines := 1 + rng.IntN(4)
		var units []int32
		var subtotal int32
		for range lines {
			unit, qty := int32(1+rng.IntN(5000)), 1+rng.IntN(5)
			for range qty {
				units = append(units, unit)
				subtotal += unit
			}
		}
		discount := int32(1 + rng.IntN(int(subtotal)))
		paid := subtotal - discount
		var toWallet, toCard int32
		for _, u := range units {
			w, _ := refundFor(account, true, false, paidUnit(u, discount, subtotal))
			c, _ := refundFor(pgtype.Text{}, true, true, paidUnit(u, discount, subtotal))
			toWallet += w
			toCard += c
		}
		if toWallet > paid || toCard > paid {
			t.Fatalf("units %v discount %d: wallet %d card %d > paid %d", units, discount, toWallet, toCard, paid)
		}
		// A wallet buyer also got cashback on the total: still no profit.
		if int64(toWallet)+wallet.CashbackCents(int64(paid)) > int64(paid) {
			t.Fatalf("units %v discount %d: wallet refunds plus cashback exceed %d", units, discount, paid)
		}
	}
}
