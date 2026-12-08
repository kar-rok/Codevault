// What a cart change looks like before the server confirms it. Quantities
// are absolute, so replaying pending changes on a newer cart never counts a
// click twice.
import { MAX_QTY } from "./line";
import type { PricedCart, PricedLine } from "./price";
import { summarize } from "./summary";

export type CartChange =
	/** vendor null: the product's featured offer, unknown here. */
	| { kind: "add"; slug: string; vendor: string | null }
	| { kind: "qty"; slug: string; vendor: string; qty: number }
	| { kind: "remove"; slug: string; vendor: string };

const isLine = (l: PricedLine, slug: string, vendor: string | null) =>
	l.slug === slug && l.vendor === vendor;

const withQty = (l: PricedLine, qty: number): PricedLine => ({
	...l,
	qty,
	lineCents: l.unitCents * qty,
});

export function applyCartChange(
	cart: PricedCart,
	change: CartChange,
): PricedCart {
	const { slug, vendor } = change;
	const line = cart.lines.find((l) => isLine(l, slug, vendor));
	switch (change.kind) {
		case "add":
			if (!line) return { ...cart, count: cart.count + 1 };
			return summarize(
				cart.lines.map((l) =>
					l === line ? withQty(l, Math.min(MAX_QTY, l.qty + 1)) : l,
				),
			);
		case "qty":
			if (change.qty < 1)
				return applyCartChange(cart, { ...change, kind: "remove" });
			return summarize(
				cart.lines.map((l) =>
					l === line ? withQty(l, Math.min(MAX_QTY, change.qty)) : l,
				),
			);
		case "remove":
			return summarize(cart.lines.filter((l) => l !== line));
	}
}
