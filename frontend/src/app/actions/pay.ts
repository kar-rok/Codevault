"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { hasLocale } from "@/i18n/dictionaries";
import { getSession } from "@/lib/auth/session";
import { clearCart } from "@/lib/cart";
import { currentCart } from "@/lib/cart/current";
import { feeCents, isMethodId, METHODS } from "@/lib/checkout/fees";
import { consumeNonce } from "@/lib/orders/nonce";
import { cardOutcome } from "@/lib/orders/pay";
import {
	canView,
	createOrder,
	getOrder,
	LAST_ORDER_COOKIE,
	setStatus,
} from "@/lib/orders/store";

const str = (f: FormData, k: string) => {
	const v = f.get(k);
	return typeof v === "string" ? v.trim() : "";
};
const langOf = (f: FormData) => {
	const lang = str(f, "lang");
	return hasLocale(lang) ? lang : "en";
};

// Creates a mock order from the server-priced cart and settles it.
// The card number is only read for the outcome; it is never stored or logged.
// TODO(stripe): real payment intents.
export async function payOrder(form: FormData) {
	const lang = langOf(form);
	// Consumed first: a double submit gets no second order.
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
		redirect(`/${lang}/checkout/payment`);
	}

	const user = await getSession();
	const fee = feeCents(method, cart.subtotalCents);
	const order = createOrder({
		owner: user?.username ?? null,
		lines: cart.lines.map(({ slug, seller, name, qty, unitCents }) => ({
			slug,
			seller,
			name,
			qty,
			unitCents,
		})),
		subtotalCents: cart.subtotalCents,
		feeCents: fee,
		totalCents: cart.subtotalCents + fee,
		method,
		status: "incomplete",
	});
	(await cookies()).set(LAST_ORDER_COOKIE, order.id, {
		httpOnly: true,
		sameSite: "lax",
		path: "/",
		maxAge: 3600,
		secure: process.env.NODE_ENV === "production",
	});

	if (kind === "provider")
		redirect(`/${lang}/checkout/provider?order=${order.id}`);
	if (cardOutcome(str(form, "card")) === "decline") {
		redirect(`/${lang}/checkout/payment?error=card`);
	}
	await fulfil(order.id);
	redirect(`/${lang}/checkout/complete/${order.id}`);
}

// The mock provider's Approve / Decline.
export async function resolveProvider(form: FormData) {
	const lang = langOf(form);
	const order = getOrder(str(form, "order"));
	const user = await getSession();
	const last = (await cookies()).get(LAST_ORDER_COOKIE)?.value;
	if (
		order?.status !== "incomplete" ||
		!canView(order, user?.username ?? null, last) ||
		// Only the latest attempt: a stale provider tab can't settle an old order.
		order.id !== last
	) {
		redirect(`/${lang}/checkout`);
	}
	if (str(form, "decision") !== "approve") {
		redirect(`/${lang}/checkout/payment?error=declined`);
	}
	await fulfil(order.id);
	redirect(`/${lang}/checkout/complete/${order.id}`);
}

async function fulfil(id: string) {
	setStatus(id, "fulfilled");
	await clearCart();
	revalidatePath("/", "layout");
}
