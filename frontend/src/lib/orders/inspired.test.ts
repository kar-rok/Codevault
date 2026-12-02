import { describe, expect, it } from "vitest";
import type { CatalogSource } from "@/lib/catalog/types";
import { product, productPage } from "../../../test/catalog-fixtures";
import { inspiredPicks } from "./inspired";
import type { Order } from "./store";

const order = (slugs: string[]) =>
	({
		status: "fulfilled",
		lines: slugs.map((slug) => ({ slug })),
	}) as unknown as Order;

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

describe("inspiredPicks", () => {
	it("bought-together first, then recommended, max 3, no cart items", async () => {
		const picks = await inspiredPicks(["cart"], "LT", catalog, [
			order(["cart", "bt"]),
		]);
		expect(slugs(picks)).toEqual(["bt", "r1", "r2"]);
	});
	it("skips products that no longer exist and duplicates", async () => {
		const picks = await inspiredPicks(["cart"], "LT", catalog, [
			order(["cart", "dead"]),
			order(["cart", "r1"]),
		]);
		expect(slugs(picks)).toEqual(["r1", "r2", "r3"]);
	});
	it("empty cart → no picks", async () => {
		expect(await inspiredPicks([], "LT", catalog, [])).toEqual([]);
	});
});
