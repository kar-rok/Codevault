package orders

// Method is a payment method id; ids match frontend src/lib/checkout/fees.ts.
type Method string

// FeeCents mirrors the frontend's mock service fees; false = unknown method.
func FeeCents(m Method, subtotal int32) (int32, bool) {
	switch m {
	case "card", "apple", "google":
		return percentOf(subtotal, 4) + 30, true
	case "paypal":
		return percentOf(subtotal, 5) + 35, true
	case "bank-swedbank", "bank-seb", "bank-luminor":
		return 49, true
	case "crypto":
		return percentOf(subtotal, 1), true
	case "wallet":
		return 0, true
	}
	return 0, false
}

// percentOf rounds half up like JS Math.round for non-negative subtotals.
func percentOf(subtotal int32, percent int64) int32 {
	return int32((int64(subtotal)*percent + 50) / 100)
}
