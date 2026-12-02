// Stripe-style test cards. TODO(stripe): real card processing.
const SUCCESS_CARD = "4242424242424242";

export function cardOutcome(number: string): "success" | "decline" {
	return number.replace(/\s+/g, "") === SUCCESS_CARD ? "success" : "decline";
}
