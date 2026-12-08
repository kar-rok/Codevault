import "server-only";
import type Stripe from "stripe";
import {
	CreditTopUpOutcome,
	SettleStripeOrderOutcome,
} from "@/gen/codevault/orders/v1/orders_service_pb";
import { authEnv } from "@/lib/auth/auth-env";
import { ordersClient } from "@/lib/grpc/client";
import { sendPurchaseEmailsOnce } from "@/lib/orders/claim-email";
import { requireStripe } from "./client";

export type SettleResult = "fulfilled" | "refunded" | "pending" | "failed";
export type TopUpResult = "credited" | "refunded";

// The only language with a dictionary; the webhook has no request locale.
const EMAIL_LANG = "en";

// Settles the order a PaymentIntent paid. The webhook passes its event id for
// a succeeded intent; the complete page passes none, so the intent is read
// from Stripe first. Shared by both, so whichever runs first does the work.
export async function settleStripe(
	paymentIntentId: string,
	eventId = "",
): Promise<SettleResult> {
	const stripe = requireStripe();
	if (!eventId) {
		const unpaid = unpaidResult(
			await stripe.paymentIntents.retrieve(paymentIntentId),
		);
		if (unpaid) return unpaid;
	}
	const { outcome, orderId } = await ordersClient().settleStripeOrder({
		paymentIntentId,
		eventId,
	});
	if (outcome === SettleStripeOrderOutcome.NEEDS_REFUND) {
		await refund(stripe, paymentIntentId);
		return "refunded";
	}
	// A duplicate event still claims: its first delivery may have died before emailing.
	await sendPurchaseEmailsOnce(
		orderId,
		authEnv(process.env).baseURL,
		EMAIL_LANG,
	);
	return "fulfilled";
}

// Credits a succeeded top-up to the wallet of the user in its metadata, which
// the top-up action set from the session. A deleted user is refunded.
export async function creditStripeTopUp(
	intent: Stripe.PaymentIntent,
	eventId = "",
): Promise<TopUpResult> {
	const userId = intent.metadata?.user_id ?? "";
	if (intent.metadata?.kind !== "top_up" || !userId) {
		throw new Error(`payment intent ${intent.id} is not a top-up`);
	}
	const { outcome } = await ordersClient().creditTopUp({
		userId,
		cents: intent.amount,
		paymentIntentId: intent.id,
		eventId,
	});
	if (outcome === CreditTopUpOutcome.USER_GONE) {
		await refund(requireStripe(), intent.id);
		return "refunded";
	}
	return "credited";
}

export type TopUpReturn = TopUpResult | "pending" | "failed";

// The balance page after Stripe's redirect: credits the caller's own top-up
// without waiting for the webhook. Whichever runs first credits it once.
export async function settleTopUpReturn(
	paymentIntentId: string,
	userId: string,
): Promise<TopUpReturn> {
	const intent = await requireStripe().paymentIntents.retrieve(paymentIntentId);
	if (intent.metadata?.kind !== "top_up" || intent.metadata.user_id !== userId)
		return "failed";
	return unpaidResult(intent) ?? creditStripeTopUp(intent);
}

/** pending/failed for an intent that hasn't succeeded; null once it has. */
export function unpaidResult(
	intent: Pick<Stripe.PaymentIntent, "status">,
): "pending" | "failed" | null {
	switch (intent.status) {
		case "succeeded":
			return null;
		case "processing":
		case "requires_action":
		case "requires_capture":
			return "pending";
		default:
			return "failed";
	}
}

// Keyed by the intent, so the webhook and the complete page can't refund twice.
// Stripe keeps idempotency keys only 24h; after that a repeat is refused as
// already refunded, which is the outcome we wanted.
async function refund(stripe: Stripe, paymentIntentId: string) {
	try {
		await stripe.refunds.create(
			{ payment_intent: paymentIntentId },
			{ idempotencyKey: `refund-${paymentIntentId}` },
		);
	} catch (err) {
		const code = (err as { code?: string } | null)?.code;
		if (code !== "charge_already_refunded") throw err;
	}
}
