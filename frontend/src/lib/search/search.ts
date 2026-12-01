import Fuse from "fuse.js";
import type { Platform, ProductView } from "@/lib/catalog/types";

import { MIN_QUERY } from "./limits";

export { MAX_QUERY, MIN_QUERY } from "./limits";

/** How much worse (Fuse score, 0 = exact) than the best hit a result may be. */
const MAX_GAP = 0.4;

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
		includeScore: true,
	});
	// Fuse's per-key threshold still lets a product through on one shared word
	// ("premium"), so drop hits far worse than the best one.
	const hits = fuse.search(query);
	const best = hits[0]?.score ?? 0;
	return hits
		.filter((r) => (r.score ?? 1) - best <= MAX_GAP)
		.slice(0, limit)
		.map((r) => r.item);
}
