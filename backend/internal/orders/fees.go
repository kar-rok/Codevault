package orders

// Method is a payment method id; ids match frontend src/lib/checkout/fees.ts.
type Method string

const (
	MethodWallet Method = "wallet"
	MethodStripe Method = "stripe"
)

// FeeCents mirrors the frontend's service fees; false = unknown method.
// Stripe charges the card fee whatever the buyer picks inside the Payment
// Element, because the amount is fixed when the order is created.
func FeeCents(m Method, subtotal int32) (int32, bool) {
	switch m {
	case MethodStripe:
		return percentOf(subtotal, 4) + 30, true
	case "bank-swedbank", "bank-seb", "bank-luminor":
		return 49, true
	case MethodWallet:
		return 0, true
	}
	return 0, false
}

// percentOf rounds half up like JS Math.round for non-negative subtotals.
func percentOf(subtotal int32, percent int64) int32 {
	return int32((int64(subtotal)*percent + 50) / 100)
}
