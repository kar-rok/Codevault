import "server-only";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/session";
import {
	addTo,
	CART_COOKIE,
	type CartLine,
	mergeLines,
	parseCookie,
	removeFrom,
	setQtyIn,
} from "./line";
import { getAccountCart, setAccountCart } from "./store";

export type { CartLine } from "./line";

const COOKIE_OPTS = {
	httpOnly: true,
	sameSite: "lax",
	path: "/",
	maxAge: 86_400,
	secure: process.env.NODE_ENV === "production",
} as const;

// Logged in: account cart. Logged out: the cv_cart cookie.
export async function getCart(): Promise<CartLine[]> {
	const user = await getSession();
	if (user) return getAccountCart(user.username);
	return parseCookie((await cookies()).get(CART_COOKIE)?.value);
}

async function update(change: (lines: CartLine[]) => CartLine[]) {
	const user = await getSession();
	if (user) {
		setAccountCart(user.username, change(getAccountCart(user.username)));
		return;
	}
	const jar = await cookies();
	const next = change(parseCookie(jar.get(CART_COOKIE)?.value));
	if (next.length === 0) jar.delete(CART_COOKIE);
	else jar.set(CART_COOKIE, JSON.stringify(next), COOKIE_OPTS);
}

export const addLine = (slug: string, seller: string) =>
	update((l) => addTo(l, slug, seller));
export const setQty = (slug: string, seller: string, qty: number) =>
	update((l) => setQtyIn(l, slug, seller, qty));
export const removeLine = (slug: string, seller: string) =>
	update((l) => removeFrom(l, slug, seller));
export const clearCart = () => update(() => []);

// On login: guest lines join the account cart. Caller clears the cookie.
export function mergeGuestCart(username: string, cookieValue?: string) {
	const guest = parseCookie(cookieValue);
	if (guest.length === 0) return;
	setAccountCart(username, mergeLines(getAccountCart(username), guest));
}
