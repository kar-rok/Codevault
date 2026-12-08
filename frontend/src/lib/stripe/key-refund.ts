import "server-only";
import type Stripe from "stripe";

// Refunds one returned key to the card that paid for it and returns the
// refund id. An earlier refund for the key (found by its metadata) is reused,
// so a retry after a lost record, even past Stripe's 24 h idempotency window,
// never refunds twice.
export async function refundKeyToCard(
	stripe: Stripe,
	a: { paymentIntentId: string; keyId: string; amountCents: number },
): Promise<string> {
	const existing = await stripe.refunds.list({
		payment_intent: a.paymentIntentId,
		limit: 100,
	});
	const earlier = existing.data.find((r) => r.metadata?.key_id === a.keyId);
	if (earlier) return earlier.id;
	const refund = await stripe.refunds.create(
		{
			payment_intent: a.paymentIntentId,
			amount: a.amountCents,
			metadata: { key_id: a.keyId },
		},
		{ idempotencyKey: `return-${a.keyId}` },
	);
	return refund.id;
}
