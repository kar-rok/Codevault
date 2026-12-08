// Cart totals from priced lines: pure, shared by the server pricing and the
// browser's optimistic cart.
import type { PricedCart, PricedLine } from "./price";

export function summarize(lines: PricedLine[]): PricedCart {
	const ok = lines.filter((l) => l.available);
	return {
		lines,
		count: ok.reduce((n, l) => n + l.qty, 0),
		subtotalCents: ok.reduce((n, l) => n + l.lineCents, 0),
		hasUnavailable: ok.length < lines.length,
		vendors: [...new Set(ok.map((l) => l.vendor))],
	};
}
