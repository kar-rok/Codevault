import { describe, expect, it, vi } from "vitest";
import type { CatalogSource } from "@/lib/catalog/types";
import { product, productPage } from "../../../test/catalog-fixtures";
import { inspiredPicks } from "./inspired";

const catalog = {
	getProduct: async (slug: string) =>
		slug === "dead"
			? null
			: productPage({
					product: { ...productPage().product, slug, name: slug },
				}),
	getLanding: async () => ({
		rows: [
			{
				key: "recommended",
				title: "R",
				products: ["cart", "r1", "r2", "r3"].map((slug) =>
					product({ slug, name: slug }),
				),
			},
		],
		brands: [],
	}),
} as unknown as CatalogSource;

const slugs = (ps: { slug: string }[]) => ps.map((p) => p.slug);
const ranked = (result: string[]) => vi.fn(async () => result);

describe("inspiredPicks", () => {
	it("inspiredPicks uses the backend ranking and survives a backend error", async () => {
		const together = ranked(["bt"]);
		expect(
			slugs(await inspiredPicks(["cart"], "LT", catalog, together)),
		).toEqual(["bt", "r1", "r2"]);
		expect(together).toHaveBeenCalledWith(["cart"], 3);
		// listBoughtTogether answers [] when the backend fails.
		expect(
			slugs(await inspiredPicks(["cart"], "LT", catalog, ranked([]))),
		).toEqual(["r1", "r2", "r3"]);
	});
	it("skips products that no longer exist and duplicates", async () => {
		const picks = await inspiredPicks(
			["cart"],
			"LT",
			catalog,
			ranked(["dead", "r1"]),
		);
		expect(slugs(picks)).toEqual(["r1", "r2", "r3"]);
	});
	it("empty cart → no picks", async () => {
		const together = ranked(["bt"]);
		expect(await inspiredPicks([], "LT", catalog, together)).toEqual([]);
		expect(together).not.toHaveBeenCalled();
	});
});
