"use server";

import { redirect } from "next/navigation";
import { hasLocale } from "@/i18n/dictionaries";
import { getSession } from "@/lib/auth/session";
import { TOP_UP_CENTS } from "@/lib/checkout/top-up";
import { walletBalanceCents } from "@/lib/checkout/wallet-balance";
import { stripeClient, stripeConfig } from "@/lib/stripe/client";
import { settleTopUpReturn, type TopUpReturn } from "@/lib/stripe/settle";

const PAYMENT_INTENT = /^pi_[A-Za-z0-9]+$/;

const str = (f: FormData, k: string) => {
	const v = f.get(k);
	return typeof v === "string" ? v.trim() : "";
};

export type TopUpStart =
	| { ok: true; clientSecret: string; publishableKey: string }
	| { ok: false; error: "amount" | "unavailable" | "failed" };

// Starts a wallet top-up for the session user. The user id goes into the
// intent's metadata from the session, never from the form.
export async function startTopUp(form: FormData): Promise<TopUpStart> {
	const lang = hasLocale(str(form, "lang")) ? str(form, "lang") : "en";
	const user = await getSession();
	if (!user) {
		redirect(
			`/${lang}/login?next=${encodeURIComponent(`/${lang}/account/balance`)}`,
		);
	}
	// Exact match on the string: "0500", "5e2" or "500; DROP" never parse.
	const cents = TOP_UP_CENTS.find((c) => String(c) === str(form, "cents"));
	if (!cents) return { ok: false, error: "amount" };
	const stripe = stripeClient();
	const config = stripeConfig();
	if (!stripe || !config) return { ok: false, error: "unavailable" };
	try {
		const intent = await stripe.paymentIntents.create({
			amount: cents,
			currency: "eur",
			automatic_payment_methods: { enabled: true },
			metadata: { kind: "top_up", user_id: user.id },
		});
		if (!intent.client_secret) throw new Error("intent without client secret");
		return {
			ok: true,
			clientSecret: intent.client_secret,
			publishableKey: config.publishableKey,
		};
	} catch (err) {
		console.error(
			"startTopUp",
			err instanceof Error ? err.message : "unknown error",
		);
		return { ok: false, error: "failed" };
	}
}

export type TopUpConfirm = {
	status: TopUpReturn;
	/** The balance after the credit; null when unknown. */
	balanceCents: number | null;
};

// After Stripe's redirect: credits the caller's own succeeded top-up (the
// webhook may not have yet) and reads the new balance.
export async function confirmTopUp(
	paymentIntentId: string,
): Promise<TopUpConfirm> {
	const user = await getSession();
	if (!user || !PAYMENT_INTENT.test(paymentIntentId)) {
		return { status: "failed", balanceCents: null };
	}
	const status = await settleTopUpReturn(paymentIntentId, user.id).catch(
		(err) => {
			console.error(
				"confirmTopUp",
				err instanceof Error ? err.message : "unknown error",
			);
			return "pending" as const;
		},
	);
	return { status, balanceCents: await walletBalanceCents() };
}
