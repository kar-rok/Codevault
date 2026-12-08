"use server";

import { Code, ConnectError } from "@connectrpc/connect";
import { refresh } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type Stripe from "stripe";
import { hasLocale } from "@/i18n/dictionaries";
import { getSession } from "@/lib/auth/session";
import { clearCart } from "@/lib/cart";
import { currentCart } from "@/lib/cart/current";
import { DISCOUNT_COOKIE } from "@/lib/checkout/discount";
import { isMethodId, methodKind } from "@/lib/checkout/fees";
import {
	attachPaymentIntent,
	createOrder,
	HOLD_COOKIE,
	LAST_ORDER_COOKIE,
	LAST_TOKEN_COOKIE,
	orderByToken,
	payWithWallet as payOrderFromWallet,
	settleOrder,
	viewableOrder,
} from "@/lib/orders/backend";
import { sendPurchaseEmailsOnce } from "@/lib/orders/claim-email";
import { consumeNonce } from "@/lib/orders/nonce";
import { cardOutcome } from "@/lib/orders/pay";
import { stripeClient } from "@/lib/stripe/client";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// A signed-in buyer's address comes from the session (a demo visitor's is
// test@codevault, which has no dot); only a typed guest address is checked.
async function buyerEmail(form: FormData): Promise<string | null> {
	const user = await getSession();
	if (user) return user.email;
	const email = str(form, "email");
	return EMAIL.test(email) ? email : null;
}

const str = (f: FormData, k: string) => {
	const v = f.get(k);
	return typeof v === "string" ? v.trim() : "";
};
const langOf = (f: FormData) => {
	const lang = str(f, "lang");
	return hasLocale(lang) ? lang : "en";
};
const cookieOptions = {
	httpOnly: true,
	sameSite: "lax",
	path: "/",
	maxAge: 3600,
	secure: process.env.NODE_ENV === "production",
} as const;

type Created = { orderId: string; token: string };

// The browser's proof of its last order; LAST_TOKEN also marks the checkout
// as unfinished until its cart is cleared.
async function rememberOrder(created: Created) {
	const jar = await cookies();
	jar.set(LAST_ORDER_COOKIE, created.orderId, cookieOptions);
	jar.set(LAST_TOKEN_COOKIE, created.token, cookieOptions);
}

// Mock banks, and the mock card while Stripe isn't configured (dev only).
// The card number is only read for the outcome; it is never stored or logged.
// Totals come from the backend's prices.
export async function payOrder(form: FormData) {
	const lang = langOf(form);
	const payment = `/${lang}/checkout/payment`;
	// Consumed first: a double submit gets no second order.
	if (!consumeNonce(str(form, "nonce"))) redirect(`/${lang}/checkout`);
	const cart = await currentCart();
	if (cart.count === 0 || cart.hasUnavailable) redirect(`/${lang}/checkout`);

	const method = str(form, "method");
	const kind = methodKind(method);
	const cardFilled = ["card", "name", "exp", "cvc"].every((k) => str(form, k));
	if (
		!isMethodId(method) ||
		kind === "wallet" ||
		(kind === "stripe" && (stripeClient() !== null || !cardFilled))
	) {
		redirect(payment);
	}
	const email = await buyerEmail(form);
	if (!email) redirect(payment);

	const created = await createOrder({ method, email }).catch((err) => {
		console.error("payOrder", err);
		return null;
	});
	if (!created) redirect(`${payment}?error=failed`);
	if ("short" in created) redirect(`${payment}?error=stock`);
	if ("discountRefused" in created) redirect(`${payment}?error=discount`);
	await rememberOrder(created);

	if (kind === "provider") {
		redirect(`/${lang}/checkout/provider?order=${created.orderId}`);
	}
	if (cardOutcome(str(form, "card")) === "decline") {
		// The hold stays so a retry keeps its keys.
		await settle(created.orderId, false, true, lang);
		redirect(`${payment}?error=card`);
	}
	await fulfil(created.orderId, lang);
	redirect(`/${lang}/checkout/complete/${created.orderId}`);
}

// The mock bank's Approve / Decline.
export async function resolveProvider(form: FormData) {
	const lang = langOf(form);
	const order = await viewableOrder(str(form, "order"));
	const jar = await cookies();
	if (
		order?.status !== "incomplete" ||
		methodKind(order.method) !== "provider" ||
		// Only the latest attempt: a stale provider tab can't settle an old order.
		order.id !== jar.get(LAST_ORDER_COOKIE)?.value
	) {
		redirect(`/${lang}/checkout`);
	}
	if (str(form, "decision") !== "approve") {
		await settle(order.id, false, false, lang);
		redirect(`/${lang}/checkout/payment?error=declined`);
	}
	await fulfil(order.id, lang);
	redirect(`/${lang}/checkout/complete/${order.id}`);
}

export type StartFailure =
	| "expired"
	| "cart"
	| "email"
	| "stock"
	| "discount"
	| "failed";
export type StartResult =
	| { ok: true; clientSecret: string; orderId: string }
	| { ok: false; error: StartFailure };

// Starts a Stripe payment: one order, one PaymentIntent for the backend's
// total. The browser then confirms it with the Payment Element; the webhook
// or the complete page settles it.
export async function startStripePayment(form: FormData): Promise<StartResult> {
	if (!consumeNonce(str(form, "nonce"))) return { ok: false, error: "expired" };
	const stripe = stripeClient();
	if (!stripe) return { ok: false, error: "failed" };
	const cart = await currentCart();
	if (cart.count === 0 || cart.hasUnavailable)
		return { ok: false, error: "cart" };
	const email = await buyerEmail(form);
	if (!email) return { ok: false, error: "email" };
	try {
		await cancelPreviousIntent(stripe);
		const created = await createOrder({ method: "stripe", email });
		if ("short" in created) return { ok: false, error: "stock" };
		if ("discountRefused" in created) return { ok: false, error: "discount" };
		await rememberOrder(created);
		const intent = await createIntent(stripe, created);
		await attachPaymentIntent(created.orderId, intent.id);
		if (!intent.client_secret) throw new Error("intent without client secret");
		return {
			ok: true,
			clientSecret: intent.client_secret,
			orderId: created.orderId,
		};
	} catch (err) {
		// The message only: errors can carry request details.
		console.error(
			"startStripePayment",
			err instanceof Error ? err.message : "unknown error",
		);
		return { ok: false, error: "failed" };
	}
}

async function createIntent(stripe: Stripe, created: Created) {
	// The amount is the backend's total, never the browser's.
	const order = await orderByToken(created.token);
	if (!order) throw new Error(`order ${created.orderId} not readable`);
	return stripe.paymentIntents.create(
		{
			amount: order.totalCents,
			currency: "eur",
			automatic_payment_methods: { enabled: true },
			metadata: { kind: "order", order_id: created.orderId },
		},
		{ idempotencyKey: `pi-${created.orderId}` },
	);
}

// A new start supersedes the browser's previous Stripe order. If that intent
// already succeeded, cancel fails and its webhook refunds the dead order.
async function cancelPreviousIntent(stripe: Stripe) {
	const last = (await cookies()).get(LAST_ORDER_COOKIE)?.value ?? "";
	const previous = last ? await viewableOrder(last) : null;
	if (previous?.status !== "incomplete" || !previous.paymentIntentId) return;
	await stripe.paymentIntents
		.cancel(previous.paymentIntentId)
		.catch(() => undefined);
}

type WalletOutcome =
	| { orderId: string }
	| "short"
	| "failed"
	| "insufficient"
	| "discount"
	| "conflict";

const WALLET_ERRORS = {
	short: "stock",
	failed: "failed",
	insufficient: "balance",
	discount: "discount",
	conflict: "stock",
} as const;

// Pays the whole order from the signed-in user's wallet.
export async function payWithWallet(form: FormData) {
	const lang = langOf(form);
	const payment = `/${lang}/checkout/payment`;
	if (!consumeNonce(str(form, "nonce"))) redirect(`/${lang}/checkout`);
	const user = await getSession();
	if (!user) redirect(`/${lang}/login?next=${encodeURIComponent(payment)}`);
	const cart = await currentCart();
	if (cart.count === 0 || cart.hasUnavailable) redirect(`/${lang}/checkout`);

	const outcome = await payFromWallet(user.email);
	if (typeof outcome === "string") {
		redirect(`${payment}?error=${WALLET_ERRORS[outcome]}`);
	}
	await afterPayment(outcome.orderId, lang);
	redirect(`/${lang}/checkout/complete/${outcome.orderId}`);
}

async function payFromWallet(email: string): Promise<WalletOutcome> {
	try {
		const created = await createOrder({ method: "wallet", email });
		if ("short" in created) return "short";
		if ("discountRefused" in created) return "discount";
		await rememberOrder(created);
		const paid = await payOrderFromWallet(created.orderId);
		return paid === "ok" ? { orderId: created.orderId } : paid;
	} catch (err) {
		console.error("payWithWallet", err);
		return "failed";
	}
}

// Clears the cart and hold once the browser's own order is paid. The complete
// page calls it too, because a Stripe payment returns there rather than to an
// action; LAST_TOKEN marks a checkout not finished yet, so it runs once.
export async function finishCheckout(orderId: string) {
	const jar = await cookies();
	if (
		!jar.get(LAST_TOKEN_COOKIE) ||
		jar.get(LAST_ORDER_COOKIE)?.value !== orderId
	) {
		return;
	}
	jar.delete(HOLD_COOKIE);
	jar.delete(LAST_TOKEN_COOKIE);
	jar.delete(DISCOUNT_COOKIE);
	await clearCart();
	// The current page and its layout (header cart) re-render; other pages
	// are rendered fresh on the next visit anyway.
	refresh();
}

// Settles, or redirects to where a failed settle leaves the buyer: a conflict
// means another request already settled it (or the hold lost its keys).
async function settle(
	orderId: string,
	approve: boolean,
	keepHold: boolean,
	lang: string,
) {
	let target: string;
	try {
		await settleOrder(orderId, approve, keepHold);
		return;
	} catch (err) {
		const payment = `/${lang}/checkout/payment`;
		if (ConnectError.from(err).code !== Code.FailedPrecondition) {
			console.error("settleOrder", err);
			target = `${payment}?error=failed`;
		} else {
			const order = await viewableOrder(orderId).catch(() => null);
			const refusal =
				ConnectError.from(err).rawMessage === "discount_used"
					? "discount"
					: approve
						? "stock"
						: "declined";
			target =
				order?.status === "fulfilled"
					? `/${lang}/checkout/complete/${orderId}`
					: `${payment}?error=${refusal}`;
		}
	}
	redirect(target);
}

async function fulfil(orderId: string, lang: string) {
	await settle(orderId, true, false, lang);
	await afterPayment(orderId, lang);
}

async function afterPayment(orderId: string, lang: string) {
	await finishCheckout(orderId);
	const h = await headers();
	try {
		await sendPurchaseEmailsOnce(
			orderId,
			h.get("origin") ?? `http://${h.get("host")}`,
			lang,
		);
	} catch (err) {
		// The order is paid; a lost email must not turn that into an error page.
		console.error("purchase emails", err);
	}
}
