import "server-only";
import { cartClient } from "@/lib/grpc/client";
import { type CartLine, mergeLines, parseCookie } from "./line";

// The backend keeps signed-in carts (3 days from the last change); the user
// always comes from the session token.

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const isControl = (c: string) => {
	const code = c.charCodeAt(0);
	return code < 0x20 || code === 0x7f;
};

// A guest cookie can hold lines the backend refuses; one would sink the
// whole cart, so they are dropped.
const storable = (l: CartLine) =>
	SLUG.test(l.slug) && ![...l.vendor].some(isControl);

// token: a session not on the request yet (right after sign-in).
const callOptions = (token?: string) =>
	token ? { headers: { "x-session-token": token } } : undefined;

async function readCart(token?: string): Promise<CartLine[]> {
	const res = await cartClient().getCart({}, callOptions(token));
	return res.lines.map((l) => ({
		slug: l.productSlug,
		vendor: l.vendor,
		qty: l.qty,
	}));
}

// The session user's cart; empty when the backend fails, so pages still render.
export async function getAccountCart(): Promise<CartLine[]> {
	try {
		return await readCart();
	} catch (err) {
		console.error(
			"[cart] get failed:",
			err instanceof Error ? err.message : "unknown error",
		);
		return [];
	}
}

export async function setAccountCart(
	lines: CartLine[],
	token?: string,
): Promise<void> {
	await cartClient().setCart(
		{
			lines: lines
				.filter(storable)
				.map((l) => ({ productSlug: l.slug, vendor: l.vendor, qty: l.qty })),
		},
		callOptions(token),
	);
}

// On sign-in: guest lines join the new session's cart. Throws when the
// backend fails, so the caller keeps the guest cookie.
export async function mergeGuestCart(
	cookieValue: string | undefined,
	token: string,
): Promise<void> {
	const guest = parseCookie(cookieValue);
	if (guest.length === 0) return;
	await setAccountCart(mergeLines(await readCart(token), guest), token);
}
