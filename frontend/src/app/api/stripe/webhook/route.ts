import type Stripe from "stripe";
import { stripeClient, stripeConfig } from "@/lib/stripe/client";
import { creditStripeTopUp, settleStripe } from "@/lib/stripe/settle";

// Stripe signs the exact bytes it sent, so the body is read raw.
export const runtime = "nodejs";

export async function POST(req: Request): Promise<Response> {
	const secret = stripeConfig()?.webhookSecret;
	const stripe = stripeClient();
	if (!secret || !stripe) return new Response(null, { status: 503 });

	let event: Stripe.Event;
	try {
		event = await stripe.webhooks.constructEventAsync(
			await req.text(),
			req.headers.get("stripe-signature") ?? "",
			secret,
		);
	} catch {
		return new Response(null, { status: 400 });
	}
	// payment_failed is not final in Stripe (the buyer can retry the same
	// intent), so only a success changes anything.
	if (event.type !== "payment_intent.succeeded") {
		return new Response(null, { status: 200 });
	}
	try {
		await handleSucceeded(event.data.object, event.id);
	} catch (err) {
		// Ids only: never the intent object or its client secret.
		console.error(
			`stripe webhook ${event.id} for ${event.data.object.id}:`,
			err instanceof Error ? err.message : "unknown error",
		);
		return new Response(null, { status: 500 });
	}
	return new Response(null, { status: 200 });
}

async function handleSucceeded(intent: Stripe.PaymentIntent, eventId: string) {
	if (intent.metadata?.kind === "top_up") {
		await creditStripeTopUp(intent, eventId);
		return;
	}
	await settleStripe(intent.id, eventId);
}
