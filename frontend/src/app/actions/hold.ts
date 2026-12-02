"use server";

import { cookies } from "next/headers";
import { getCart } from "@/lib/cart";
import { HOLD_COOKIE, holdCart, type Shortfall } from "@/lib/orders/backend";

const HOLD_MAX_AGE = 15 * 60;

export type HoldResult =
	| { ok: true; short: Shortfall[] }
	| { ok: false; error: string };

// Holds (or refreshes the hold on) the cart's keys for 15 minutes. Runs as an
// action on mount because cookies can't be set while a page renders.
export async function refreshHold(): Promise<HoldResult> {
	try {
		const { holdId, short } = await holdCart(await getCart());
		(await cookies()).set(HOLD_COOKIE, holdId, {
			httpOnly: true,
			sameSite: "lax",
			path: "/",
			maxAge: HOLD_MAX_AGE,
			secure: process.env.NODE_ENV === "production",
		});
		return { ok: true, short };
	} catch (err) {
		console.error("refreshHold", err);
		return { ok: false, error: "Could not reserve your keys." };
	}
}
