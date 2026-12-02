"use server";

import { Code, ConnectError } from "@connectrpc/connect";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { hasLocale } from "@/i18n/dictionaries";
import { getSession } from "@/lib/auth/session";
import { clearCart } from "@/lib/cart";
import { currentCart } from "@/lib/cart/current";
import { isMethodId, METHODS } from "@/lib/checkout/fees";
import {
	createOrder,
	HOLD_COOKIE,
	LAST_ORDER_COOKIE,
	LAST_TOKEN_COOKIE,
	orderByToken,
	settleOrder,
	viewableOrder,
} from "@/lib/orders/backend";
import { sendPurchaseEmails } from "@/lib/orders/email";
import { consumeNonce } from "@/lib/orders/nonce";
import { cardOutcome } from "@/lib/orders/pay";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

// Creates an order from the held cart and settles it. The card number is only
// read for the outcome; it is never stored or logged. Totals come from the
// backend's prices. TODO(stripe): real payment intents.
export async function payOrder(form: FormData) {
	const lang = langOf(form);
	const payment = `/${lang}/checkout/payment`;
	// Consumed first: a double submit gets no second order.
	// TODO(stripe): idempotency keys on the payment intent.
	if (!consumeNonce(str(form, "nonce"))) redirect(`/${lang}/checkout`);
	const cart = await currentCart();
	if (cart.count === 0 || cart.hasUnavailable) redirect(`/${lang}/checkout`);

	const method = str(form, "method");
	const kind = METHODS.find((m) => m.id === method)?.kind;
	const cardFilled = ["card", "name", "exp", "cvc"].every((k) => str(form, k));
	if (
		!isMethodId(method) ||
		kind === "wallet" ||
		(kind === "card" && !cardFilled)
	) {
		redirect(payment);
	}
	const user = await getSession();
	const email = user?.email ?? str(form, "email");
	if (!EMAIL.test(email)) redirect(payment);

	const created = await createOrder({ method, email }).catch((err) => {
		console.error("payOrder", err);
		return null;
	});
	if (!created) redirect(`${payment}?error=failed`);
	if ("short" in created) redirect(`${payment}?error=stock`);
	const jar = await cookies();
	jar.set(LAST_ORDER_COOKIE, created.orderId, cookieOptions);
	jar.set(LAST_TOKEN_COOKIE, created.token, cookieOptions);

	if (kind === "provider") {
		redirect(`/${lang}/checkout/provider?order=${created.orderId}`);
	}
	if (cardOutcome(str(form, "card")) === "decline") {
		// The hold stays so a retry keeps its keys.
		await settle(created.orderId, false, true, lang);
		redirect(`${payment}?error=card`);
	}
	await fulfil(created.orderId, created.token, lang);
	redirect(`/${lang}/checkout/complete/${created.orderId}`);
}

// The mock provider's Approve / Decline.
export async function resolveProvider(form: FormData) {
	const lang = langOf(form);
	const order = await viewableOrder(str(form, "order"));
	const jar = await cookies();
	if (
		order?.status !== "incomplete" ||
		// Only the latest attempt: a stale provider tab can't settle an old order.
		order.id !== jar.get(LAST_ORDER_COOKIE)?.value
	) {
		redirect(`/${lang}/checkout`);
	}
	if (str(form, "decision") !== "approve") {
		await settle(order.id, false, false, lang);
		redirect(`/${lang}/checkout/payment?error=declined`);
	}
	await fulfil(order.id, jar.get(LAST_TOKEN_COOKIE)?.value ?? "", lang);
	redirect(`/${lang}/checkout/complete/${order.id}`);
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
			target =
				order?.status === "fulfilled"
					? `/${lang}/checkout/complete/${orderId}`
					: `${payment}?error=${approve ? "stock" : "declined"}`;
		}
	}
	redirect(target);
}

async function fulfil(orderId: string, token: string, lang: string) {
	await settle(orderId, true, false, lang);
	const jar = await cookies();
	jar.delete(HOLD_COOKIE);
	jar.delete(LAST_TOKEN_COOKIE);
	await clearCart();
	revalidatePath("/", "layout");
	const [order, h] = await Promise.all([orderByToken(token), headers()]);
	if (order) {
		sendPurchaseEmails(
			order,
			token,
			h.get("origin") ?? `http://${h.get("host")}`,
			lang,
		);
	}
}
