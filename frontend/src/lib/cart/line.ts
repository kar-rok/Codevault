// Cart lines: pure helpers shared by the cookie and account carts. No prices, ever.

export type CartLine = { slug: string; seller: string; qty: number };

export const MAX_QTY = 10;
export const MAX_LINES = 20;
export const CART_COOKIE = "cv_cart";

const clampQty = (qty: number) => Math.min(MAX_QTY, Math.max(1, qty));
const same = (l: CartLine, slug: string, seller: string) =>
	l.slug === slug && l.seller === seller;

function isLine(v: unknown): v is CartLine {
	if (typeof v !== "object" || v === null) return false;
	const l = v as Record<string, unknown>;
	return (
		typeof l.slug === "string" &&
		l.slug.length > 0 &&
		l.slug.length <= 200 &&
		typeof l.seller === "string" &&
		l.seller.length > 0 &&
		l.seller.length <= 200 &&
		Number.isInteger(l.qty) &&
		(l.qty as number) >= 1
	);
}

// Keeps valid lines only, merges duplicates, applies caps.
export function sanitize(raw: unknown): CartLine[] {
	if (!Array.isArray(raw)) return [];
	let out: CartLine[] = [];
	for (const v of raw) {
		if (isLine(v)) out = addTo(out, v.slug, v.seller, v.qty);
	}
	return out;
}

export function parseCookie(value: string | undefined): CartLine[] {
	if (!value) return [];
	try {
		return sanitize(JSON.parse(value));
	} catch {
		return [];
	}
}

export function addTo(
	lines: CartLine[],
	slug: string,
	seller: string,
	qty = 1,
): CartLine[] {
	if (lines.some((l) => same(l, slug, seller))) {
		return lines.map((l) =>
			same(l, slug, seller) ? { ...l, qty: clampQty(l.qty + qty) } : l,
		);
	}
	if (lines.length >= MAX_LINES) return lines;
	return [...lines, { slug, seller, qty: clampQty(qty) }];
}

export function setQtyIn(
	lines: CartLine[],
	slug: string,
	seller: string,
	qty: number,
): CartLine[] {
	if (!Number.isFinite(qty) || qty < 1) return removeFrom(lines, slug, seller);
	return lines.map((l) =>
		same(l, slug, seller) ? { ...l, qty: clampQty(Math.floor(qty)) } : l,
	);
}

export function removeFrom(
	lines: CartLine[],
	slug: string,
	seller: string,
): CartLine[] {
	return lines.filter((l) => !same(l, slug, seller));
}

export function mergeLines(a: CartLine[], b: CartLine[]): CartLine[] {
	return b.reduce((acc, l) => addTo(acc, l.slug, l.seller, l.qty), a);
}
