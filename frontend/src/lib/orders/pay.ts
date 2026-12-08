// Mock-card fallback when Stripe isn't configured: Stripe-style test cards.
const SUCCESS_CARD = "4242424242424242";

export function cardOutcome(number: string): "success" | "decline" {
	return number.replace(/\s+/g, "") === SUCCESS_CARD ? "success" : "decline";
}
