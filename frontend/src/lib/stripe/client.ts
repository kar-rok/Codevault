import "server-only";
import Stripe from "stripe";
import { type StripeEnv, stripeEnv } from "./stripe-env";

// Pinned so a Stripe account upgrade can't change response shapes under us.
export const STRIPE_API_VERSION = "2026-11-18.endive";

let client: Stripe | null | undefined;

/** Stripe keys, or null in dev without them (mock card fallback). */
export const stripeConfig = (): StripeEnv | null => stripeEnv(process.env);

export function stripeClient(): Stripe | null {
	if (client !== undefined) return client;
	const env = stripeConfig();
	client = env
		? new Stripe(env.secretKey, {
				apiVersion: STRIPE_API_VERSION,
				maxNetworkRetries: 2,
				telemetry: false,
				...env.api,
			})
		: null;
	return client;
}

export function requireStripe(): Stripe {
	const stripe = stripeClient();
	if (!stripe) throw new Error("Stripe is not configured");
	return stripe;
}
