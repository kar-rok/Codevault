import { getCatalog } from "@/lib/catalog";
import type { CatalogSource, ProductView } from "@/lib/catalog/types";
import { listBoughtTogether } from "./backend";

const LIMIT = 3;

type Ranking = (slugs: string[], limit: number) => Promise<string[]>;

// "Inspired by your picks": products bought together with the cart's (from
// fulfilled orders), topped up from the landing "recommended" row. Never
// repeats cart items; empty cart → none.
export async function inspiredPicks(
	cartSlugs: string[],
	country: string,
	catalog: CatalogSource = getCatalog(),
	together: Ranking = listBoughtTogether,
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

	const ranked = await together(cartSlugs, LIMIT);
	const pages = await Promise.all(
		ranked.map((s) => catalog.getProduct(s, country)),
	);
	for (const page of pages) if (page) add(page.product);
	if (picks.length < LIMIT) {
		const landing = await catalog.getLanding(country);
		const row = landing.rows.find((r) => r.key === "recommended");
		for (const p of row?.products ?? []) add(p);
	}
	return picks;
}
