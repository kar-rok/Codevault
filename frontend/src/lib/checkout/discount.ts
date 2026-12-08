import "server-only";
import { cookies } from "next/headers";
import type { CartLine } from "@/lib/cart";
import type { PricedCart } from "@/lib/cart/price";
import { ordersClient } from "@/lib/grpc/client";

/** The applied discount code; the backend re-checks it on every use. */
export const DISCOUNT_COOKIE = "cv_discount";

const CODE = /^[A-Za-z0-9_-]{1,32}$/;
const REASONS = ["", "unknown", "expired", "min_purchase", "used"] as const;

export type DiscountReason = (typeof REASONS)[number];
export type DiscountQuote = {
	discountCents: number;
	subtotalCents: number;
	/** 0 when the code has no minimum. */
	minPurchaseCents: number;
	reason: DiscountReason;
};
/** The cookie's code and what it takes off the cart now; quote null when unknown. */
export type CartDiscount = { code: string; quote: DiscountQuote | null };

export const isDiscountCode = (v: string) => CODE.test(v);

const isReason = (v: string): v is DiscountReason =>
	(REASONS as readonly string[]).includes(v);

// What code takes off lines for email ("" = not known yet). Null when the
// backend can't say: callers then show no discount.
export async function quoteDiscount(
	code: string,
	lines: CartLine[],
	email = "",
): Promise<DiscountQuote | null> {
	if (!isDiscountCode(code) || lines.length === 0) return null;
	try {
		const res = await ordersClient().quoteDiscount({
			code,
			lines: lines.map(({ slug, vendor, qty }) => ({ slug, vendor, qty })),
			email,
		});
		if (!isReason(res.reason)) return null;
		return {
			discountCents: res.discountCents,
			subtotalCents: res.subtotalCents,
			minPurchaseCents: res.minPurchaseCents,
			reason: res.reason,
		};
	} catch (err) {
		console.error(
			"quoteDiscount",
			err instanceof Error ? err.message : "unknown error",
		);
		return null;
	}
}

export async function discountCode(): Promise<string> {
	const code = (await cookies()).get(DISCOUNT_COOKIE)?.value ?? "";
	return isDiscountCode(code) ? code : "";
}

// Re-quotes the applied code against the cart as it is now, so an edited
// cart never shows a stale discount.
export async function cartDiscount(
	cart: PricedCart,
	email?: string,
): Promise<CartDiscount | null> {
	const code = await discountCode();
	if (!code) return null;
	const lines = cart.lines.filter((l) => l.available);
	return { code, quote: await quoteDiscount(code, lines, email) };
}

/** Cents the cart's code takes off right now; 0 unless it applies. */
export const appliedCents = (d: CartDiscount | null) =>
	d?.quote?.reason === "" ? d.quote.discountCents : 0;
