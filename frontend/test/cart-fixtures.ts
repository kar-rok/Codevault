import type { PricedCart, PricedLine } from "@/lib/cart/price";

export function pricedLine(overrides: Partial<PricedLine> = {}): PricedLine {
	return {
		slug: "elden-ring",
		vendor: "PixelVault",
		qty: 1,
		name: "Elden Ring",
		imageKey: null,
		platform: "steam",
		compatible: true,
		available: true,
		unitCents: 1000,
		lineCents: 1000,
		...overrides,
	};
}

export function pricedCart(lines: PricedLine[] = []): PricedCart {
	const ok = lines.filter((l) => l.available);
	return {
		lines,
		count: ok.reduce((n, l) => n + l.qty, 0),
		subtotalCents: ok.reduce((n, l) => n + l.lineCents, 0),
		hasUnavailable: ok.length < lines.length,
		vendors: [...new Set(ok.map((l) => l.vendor))],
	};
}
