"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { authEnv } from "@/lib/auth/auth-env";
import {
	HUMAN_COOKIE,
	HUMAN_TTL_MS,
	signHuman,
	verifyTurnstile,
} from "@/lib/checkout/human";
import { viewableOrder } from "@/lib/orders/backend";

// Cloudflare caps response tokens at 2048 characters.
const MAX_TOKEN = 2048;

// Passing Turnstile unlocks the keys of an order this visitor can already see.
export async function verifyHuman(
	orderId: string,
	token: string,
): Promise<{ ok: boolean }> {
	if (typeof token !== "string" || !token || token.length > MAX_TOKEN)
		return { ok: false };
	if (typeof orderId !== "string" || !(await viewableOrder(orderId)))
		return { ok: false };
	const env = authEnv(process.env);
	if (!(await verifyTurnstile(token, env.turnstileSecretKey)))
		return { ok: false };
	(await cookies()).set(HUMAN_COOKIE, signHuman(orderId), {
		httpOnly: true,
		sameSite: "lax",
		secure: env.production,
		maxAge: HUMAN_TTL_MS / 1000,
		path: "/",
	});
	// The keys render on the server once the cookie is set; refreshing here
	// saves the browser a second round trip.
	refresh();
	return { ok: true };
}
