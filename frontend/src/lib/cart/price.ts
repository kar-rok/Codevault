import { getCatalog } from "@/lib/catalog";
import type {
	CatalogSource,
	Platform,
	ProductPageView,
} from "@/lib/catalog/types";
import type { CartLine } from "./line";

export type PricedLine = CartLine & {
	name: string;
	imageUrl: string | null;
	platform: Platform;
	compatible: boolean;
	/** False when the product or the vendor's offer is gone. */
	available: boolean;
	unitCents: number;
	lineCents: number;
};

export type PricedCart = {
	lines: PricedLine[];
	/** Units across available lines. */
	count: number;
	subtotalCents: number;
	hasUnavailable: boolean;
	/** Distinct vendors of available lines. */
	vendors: string[];
};

// Re-prices from the catalog on every call: carts never store prices.
export async function priceCart(
	lines: CartLine[],
	country: string,
	catalog: CatalogSource = getCatalog(),
): Promise<PricedCart> {
	const slugs = [...new Set(lines.map((l) => l.slug))];
	const pages = new Map<string, ProductPageView | null>(
		await Promise.all(
			slugs.map(
				async (s) => [s, await catalog.getProduct(s, country)] as const,
			),
		),
	);
	const priced = lines.map((line): PricedLine => {
		const page = pages.get(line.slug);
		const offer = page
			? [...page.recommended, ...page.others].find(
					(o) => o.vendorName === line.vendor,
				)
			: undefined;
		const unitCents = offer?.finalCents ?? 0;
		return {
			...line,
			name: page?.product.name ?? line.slug,
			imageUrl: page?.product.imageUrl ?? null,
			platform: page?.product.platform ?? "other",
			compatible: page?.product.compatible ?? true,
			available: offer !== undefined,
			unitCents,
			lineCents: unitCents * line.qty,
		};
	});
	const ok = priced.filter((l) => l.available);
	return {
		lines: priced,
		count: ok.reduce((n, l) => n + l.qty, 0),
		subtotalCents: ok.reduce((n, l) => n + l.lineCents, 0),
		hasUnavailable: ok.length < priced.length,
		vendors: [...new Set(ok.map((l) => l.vendor))],
	};
}
