import Fuse from "fuse.js";
import type { Platform, ProductView } from "@/lib/catalog/types";

/** Shorter queries match too much to be useful. */
export const MIN_QUERY = 3;
export const MAX_QUERY = 100;

// Fuzzy match on name (mostly), platform and region, so typos still find
// the product. Kept behind this function so a search service could replace it.
export function searchProducts(
	products: ProductView[],
	text: string,
	platformLabels: Record<Platform, string>,
	limit?: number,
): ProductView[] {
	const query = text.trim();
	if (query.length < MIN_QUERY) return [];
	const fuse = new Fuse(products, {
		keys: [
			{ name: "name", weight: 0.8 },
			{
				name: "platform",
				weight: 0.1,
				getFn: (p) => platformLabels[p.platform],
			},
			{ name: "regionLabel", weight: 0.1 },
		],
		threshold: 0.4,
		ignoreLocation: true,
	});
	return fuse
		.search(query, limit === undefined ? undefined : { limit })
		.map((r) => r.item);
}
