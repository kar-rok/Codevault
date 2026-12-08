package wallet_test

import (
	"testing"

	"github.com/Trol/Codevault/backend/internal/wallet"
)

func TestCashbackCents(t *testing.T) {
	for _, tc := range []struct{ total, want int64 }{
		{1999, 39}, {0, 0}, {100, 2}, {49, 0}, {-500, 0},
	} {
		if got := wallet.CashbackCents(tc.total); got != tc.want {
			t.Errorf("CashbackCents(%d) = %d, want %d", tc.total, got, tc.want)
		}
	}
}

func TestCodeHashIgnoresCaseAndSpaces(t *testing.T) {
	if wallet.CodeHash(" codevault-5 ") != wallet.CodeHash("CODEVAULT-5") {
		t.Fatal("hash of a padded lower-case code differs")
	}
	if got := wallet.CodeHash("CODEVAULT-5"); len(got) != 64 {
		t.Fatalf("hash %q is not 64 hex chars", got)
	}
}

func TestReturnRefundNeverBeatsWhatWasPaid(t *testing.T) {
	if got := wallet.ReturnRefundCents(1049); got != 1028 {
		t.Fatalf("ReturnRefundCents(1049) = %d, want 1028", got)
	}
	// Buying n keys earns cashback on the total; returning them all must not
	// give back more than was paid net of that cashback.
	for unit := int64(1); unit <= 5000; unit++ {
		for n := int64(1); n <= 10; n++ {
			if back := n * wallet.ReturnRefundCents(unit); back > n*unit-wallet.CashbackCents(n*unit) {
				t.Fatalf("%d x %dc: refunds %d exceed paid net of cashback", n, unit, back)
			}
		}
	}
}
