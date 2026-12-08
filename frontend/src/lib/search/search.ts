import Fuse from "fuse.js";
import type { Platform, ProductView } from "@/lib/catalog/types";

import { MIN_QUERY } from "./limits";

export { MAX_QUERY, MIN_QUERY } from "./limits";

/**
 * How close (0 = exact) a query word must come to a word in the product.
 * One wrong letter in four passes; above 0.33, "areare" finds "Sea of Thieves".
 */
const THRESHOLD = 0.3;
/** How much worse (Fuse score, 0 = exact) than the best hit a result may be. */
const MAX_GAP = 0.6;
/** Fuse's default token pattern. */
const WORD = /[\p{L}\p{M}\p{N}_]+/gu;

// Fuzzy match per word, mostly on the name, so typos still find the product
// but letters scattered across a title do not. Every query word must match
// somewhere in the product. Kept behind this function so a search service
// could replace it.
export function searchProducts(
	products: ProductView[],
	text: string,
	platformLabels: Record<Platform, string>,
	limit?: number,
): ProductView[] {
	const query = text.trim();
	if (query.length < MIN_QUERY) return [];
	// Words like "of" or "a" alone match half the catalog, and symbols are
	// not words at all (Fuse splits on the same letters and digits).
	const words = query.match(WORD) ?? [];
	if (!words.some((w) => w.length >= MIN_QUERY)) return [];
	const fuse = new Fuse(products, {
		keys: [
			{ name: "name", weight: 0.8 },
			{
				name: "platform",
				weight: 0.075,
				getFn: (p) => platformLabels[p.platform],
			},
			{ name: "regionLabel", weight: 0.075 },
			{ name: "keywords", weight: 0.05 },
		],
		threshold: THRESHOLD,
		useTokenSearch: true,
		tokenMatch: "all",
		includeScore: true,
	});
	// A weak side match (platform, region, a keyword) still passes the
	// threshold, so drop hits far worse than the best one.
	const hits = fuse.search(query);
	const best = hits[0]?.score ?? 0;
	return hits
		.filter((r) => (r.score ?? 1) - best <= MAX_GAP)
		.slice(0, limit)
		.map((r) => r.item);
}
