import { type CartLine, mergeLines, parseCookie } from "./line";

// Account carts in memory. TODO(cart): move to Redis with EXPIRE.
export const ACCOUNT_TTL_MS = 3 * 86_400_000;

type Entry = { lines: CartLine[]; expires: number };
const g = globalThis as { __cvCart?: Map<string, Entry> };
const store = () => {
	g.__cvCart ??= new Map();
	return g.__cvCart;
};

export function getAccountCart(user: string, now = Date.now()): CartLine[] {
	const entry = store().get(user);
	if (!entry) return [];
	if (entry.expires <= now) {
		store().delete(user);
		return [];
	}
	return entry.lines;
}

// Every change resets the TTL.
export function setAccountCart(
	user: string,
	lines: CartLine[],
	now = Date.now(),
) {
	if (lines.length === 0) store().delete(user);
	else store().set(user, { lines, expires: now + ACCOUNT_TTL_MS });
}

// On sign-in: guest lines join the account cart. Caller clears the cookie.
export function mergeGuestCart(userId: string, cookieValue?: string) {
	const guest = parseCookie(cookieValue);
	if (guest.length === 0) return;
	setAccountCart(userId, mergeLines(getAccountCart(userId), guest));
}
