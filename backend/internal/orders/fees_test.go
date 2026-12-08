package orders

import "testing"

func TestFeeCents(t *testing.T) {
	cases := []struct {
		method   Method
		subtotal int32
		want     int32
	}{
		{"stripe", 1000, 70},
		{"stripe", 10000, 430},
		{"bank-swedbank", 1000, 49},
		{"bank-seb", 1000, 49},
		{"bank-luminor", 1000, 49},
		{"wallet", 1000, 0},
	}
	for _, c := range cases {
		got, ok := FeeCents(c.method, c.subtotal)
		if !ok || got != c.want {
			t.Errorf("FeeCents(%s, %d) = %d, %v; want %d", c.method, c.subtotal, got, ok, c.want)
		}
	}
	for _, removed := range []Method{"cash", "card", "crypto", "paypal", "apple", "google"} {
		if _, ok := FeeCents(removed, 1000); ok {
			t.Errorf("method %q accepted", removed)
		}
	}
}
