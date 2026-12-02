import { getCatalog } from "@/lib/catalog";
import type { CatalogSource, ProductView } from "@/lib/catalog/types";
import { boughtTogether, type PastOrder } from "./picks";

const LIMIT = 3;

// "Inspired by your picks": bought-together products, topped up from the
// landing "recommended" row. Never repeats cart items; empty cart → none.
export async function inspiredPicks(
	cartSlugs: string[],
	country: string,
	catalog: CatalogSource = getCatalog(),
	// TODO(orders): bought-together from the backend; none until then.
	orders: PastOrder[] = [],
): Promise<ProductView[]> {
	if (cartSlugs.length === 0) return [];
	const taken = new Set(cartSlugs);
	const picks: ProductView[] = [];
	const add = (p: ProductView) => {
		if (picks.length < LIMIT && !taken.has(p.slug)) {
			taken.add(p.slug);
			picks.push(p);
		}
	};

	const together = await Promise.all(
		boughtTogether(cartSlugs, orders, LIMIT).map((s) =>
			catalog.getProduct(s, country),
		),
	);
	for (const page of together) if (page) add(page.product);
	if (picks.length < LIMIT) {
		const landing = await catalog.getLanding(country);
		const row = landing.rows.find((r) => r.key === "recommended");
		for (const p of row?.products ?? []) add(p);
	}
	return picks;
}
