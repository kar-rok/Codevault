import type { NextRequest } from "next/server";
import { getDictionary, hasLocale } from "@/i18n/dictionaries";
import { getCatalog, viewerCountry } from "@/lib/catalog";
import { MAX_QUERY, MIN_QUERY, searchProducts } from "@/lib/search/search";

/** Rows shown in the header dropdown. */
const DROPDOWN_LIMIT = 6;

// Live header search. Prices change per request, so nothing is cached here.
export async function GET(request: NextRequest) {
	const params = new URL(request.url).searchParams;
	const text = (params.get("text") ?? "").trim();
	const lang = params.get("lang") ?? "";
	if (!hasLocale(lang) || text.length > MAX_QUERY) {
		return Response.json({ error: "bad request" }, { status: 400 });
	}
	if (text.length < MIN_QUERY) return Response.json({ results: [] });
	try {
		const [dict, products] = await Promise.all([
			getDictionary(lang),
			getCatalog().listProducts(viewerCountry()),
		]);
		const results = searchProducts(
			products,
			text,
			dict.platforms,
			DROPDOWN_LIMIT,
		);
		// Keywords are for matching only; keep the payload to what the dropdown shows.
		return Response.json({
			results: results.map(({ keywords: _, ...p }) => p),
		});
	} catch (err) {
		console.error("search failed", err);
		return Response.json({ error: "search unavailable" }, { status: 502 });
	}
}
