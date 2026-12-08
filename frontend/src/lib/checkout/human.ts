import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { authEnv } from "@/lib/auth/auth-env";

/** Proof that this browser passed Turnstile for one order. */
export const HUMAN_COOKIE = "cv_human";
export const HUMAN_TTL_MS = 86_400_000;

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

const mac = (payload: string) =>
	createHmac("sha256", authEnv(process.env).secret)
		.update(payload)
		.digest("base64url");

// orderId.expiryMs.HMAC(orderId.expiryMs): one order per cookie.
export function signHuman(orderId: string, now = Date.now()): string {
	const payload = `${orderId}.${now + HUMAN_TTL_MS}`;
	return `${payload}.${mac(payload)}`;
}

export function isHuman(
	cookie: string | undefined,
	orderId: string,
	now = Date.now(),
): boolean {
	const parts = cookie?.split(".") ?? [];
	if (parts.length !== 3) return false;
	const [id, expiry, signature] = parts;
	if (id !== orderId || !(Number(expiry) > now)) return false;
	const want = Buffer.from(mac(`${id}.${expiry}`));
	const got = Buffer.from(signature);
	return got.length === want.length && timingSafeEqual(got, want);
}

// Cloudflare's verdict on a widget token; any failure reads as "not human".
export async function verifyTurnstile(
	token: string,
	secret: string,
	fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
	try {
		const res = await fetchImpl(SITEVERIFY, {
			method: "POST",
			body: new URLSearchParams({ secret, response: token }),
		});
		if (!res.ok) return false;
		const body = (await res.json()) as { success?: unknown };
		return body.success === true;
	} catch {
		return false;
	}
}
