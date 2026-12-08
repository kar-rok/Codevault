import type { OrderView } from "./backend";

export const MAX_QUERY_LENGTH = 100;

// Control and format characters (NUL, zero-width, bidi overrides) never belong
// in a search; they would only make the echoed text misleading.
const INVISIBLE = /[\p{Cc}\p{Cf}]/gu;
const WHITESPACE = /\s+/g;

/** The search box's `q`, made safe to match and to echo back. */
export function normalizeQuery(raw: string | string[] | undefined): string {
	const first = Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
	return first
		.replace(WHITESPACE, " ")
		.replace(INVISIBLE, "")
		.replace(WHITESPACE, " ")
		.trim()
		.slice(0, MAX_QUERY_LENGTH)
		.trimEnd();
}

// Plain substring match: q is user text, never a pattern.
export function filterOrders(orders: OrderView[], q: string): OrderView[] {
	if (!q) return orders;
	const needle = q.toLowerCase();
	return orders.filter(
		(o) =>
			o.id.toLowerCase().includes(needle) ||
			o.items.some((it) => it.name.toLowerCase().includes(needle)),
	);
}
