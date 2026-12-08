"use server";

import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/session";
import { currentCart } from "@/lib/cart/current";
import {
	DISCOUNT_COOKIE,
	type DiscountReason,
	isDiscountCode,
	quoteDiscount,
} from "@/lib/checkout/discount";

export type ApplyResult = {
	reason: DiscountReason | "failed";
	minPurchaseCents: number;
};

const COOKIE_OPTS = {
	httpOnly: true,
	sameSite: "lax",
	path: "/",
	maxAge: 86_400,
	secure: process.env.NODE_ENV === "production",
} as const;

// Keeps the code only when the backend accepts it for this cart.
export async function applyDiscount(
	_prev: ApplyResult | null,
	form: FormData,
): Promise<ApplyResult> {
	const raw = form.get("code");
	const code = typeof raw === "string" ? raw.trim().toUpperCase() : "";
	if (!isDiscountCode(code)) return { reason: "unknown", minPurchaseCents: 0 };
	const [cart, user] = await Promise.all([currentCart(), getSession()]);
	const lines = cart.lines
		.filter((l) => l.available)
		.map(({ slug, vendor, qty }) => ({ slug, vendor, qty }));
	const quote = await quoteDiscount(code, lines, user?.email ?? "");
	if (!quote) return { reason: "failed", minPurchaseCents: 0 };
	if (quote.reason === "")
		(await cookies()).set(DISCOUNT_COOKIE, code, COOKIE_OPTS);
	return { reason: quote.reason, minPurchaseCents: quote.minPurchaseCents };
}

export async function removeDiscount(): Promise<void> {
	(await cookies()).delete(DISCOUNT_COOKIE);
}
