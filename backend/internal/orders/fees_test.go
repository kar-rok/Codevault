package orders

import "testing"

func TestFeeCents(t *testing.T) {
	cases := []struct {
		method   Method
		subtotal int32
		want     int32
	}{
		{"card", 1000, 70},
		{"apple", 1000, 70},
		{"google", 1000, 70},
		{"paypal", 1000, 85},
		{"bank-swedbank", 1000, 49},
		{"bank-seb", 1000, 49},
		{"bank-luminor", 1000, 49},
		{"crypto", 1000, 10},
		{"crypto", 1050, 11},
		{"wallet", 1000, 0},
		{"card", 10000, 430},
		{"paypal", 10000, 535},
		{"crypto", 10000, 100},
	}
	for _, c := range cases {
		got, ok := FeeCents(c.method, c.subtotal)
		if !ok || got != c.want {
			t.Errorf("FeeCents(%s, %d) = %d, %v; want %d", c.method, c.subtotal, got, ok, c.want)
		}
	}
	if _, ok := FeeCents("cash", 1000); ok {
		t.Error("unknown method accepted")
	}
}
