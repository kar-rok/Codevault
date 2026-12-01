import Fuse from "fuse.js";
import type { Platform, ProductView } from "@/lib/catalog/types";

import { MIN_QUERY } from "./limits";

export { MAX_QUERY, MIN_QUERY } from "./limits";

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
			{ name: "name", weight: 0.6 },
			{ name: "keywords", weight: 0.25 },
			{
				name: "platform",
				weight: 0.1,
				getFn: (p) => platformLabels[p.platform],
			},
			{ name: "regionLabel", weight: 0.05 },
		],
		threshold: 0.4,
		ignoreLocation: true,
	});
	return fuse
		.search(query, limit === undefined ? undefined : { limit })
		.map((r) => r.item);
}
