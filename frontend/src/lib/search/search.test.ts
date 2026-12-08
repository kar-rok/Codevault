import { describe, expect, it } from "vitest";
import type { Platform, ProductView } from "@/lib/catalog/types";
import { searchProducts } from "./search";

const labels: Record<Platform, string> = {
	steam: "Steam",
	psn: "PSN",
	xbox: "Xbox",
	nintendo: "Nintendo",
	ea: "EA App",
	ubisoft: "Ubisoft Connect",
	other: "Other",
};

function product(
	name: string,
	platform: Platform = "steam",
	keywords: string[] = [],
): ProductView {
	return {
		keywords,
		slug: name.toLowerCase().replaceAll(" ", "-"),
		name,
		type: "digital_key",
		platform,
		imageKey: null,
		original: "€10.00",
		final: "€10.00",
		discountPercent: 0,
		regionLabel: "Global",
		compatible: true,
	};
}

const products = [
	product("Cyberpunk 2077"),
	product("Elden Ring Nightreign", "psn"),
	product("Elden Ring"),
	product("Hollow Knight", "nintendo"),
	product("PSN Card 20 EUR", "psn"),
	product("GTA V Premium", "steam", ["grand theft auto", "gta 5", "rockstar"]),
	product("Spotify Premium 3 Months", "other", ["music", "subscription"]),
	product("Red Dead Redemption 2", "steam", ["rdr2", "rockstar"]),
];

const names = (r: ProductView[]) => r.map((p) => p.name);

describe("searchProducts", () => {
	it("ranks an exact name first", () => {
		expect(names(searchProducts(products, "elden ring", labels))[0]).toBe(
			"Elden Ring",
		);
	});

	it("finds a product despite typos", () => {
		expect(names(searchProducts(products, "eldn rng", labels))).toContain(
			"Elden Ring",
		);
	});

	it("matches the platform label", () => {
		expect(names(searchProducts(products, "nintendo", labels))).toEqual([
			"Hollow Knight",
		]);
	});

	it("returns nothing for gibberish", () => {
		expect(searchProducts(products, "zzzzqq", labels)).toEqual([]);
	});

	it("needs at least 3 characters after trimming", () => {
		expect(searchProducts(products, "el", labels)).toEqual([]);
		expect(searchProducts(products, "  el   ", labels)).toEqual([]);
		expect(names(searchProducts(products, "  eld  ", labels))).toContain(
			"Elden Ring",
		);
	});

	it("respects the limit", () => {
		expect(searchProducts(products, "elden", labels, 1)).toHaveLength(1);
	});

	it("matches keywords", () => {
		expect(names(searchProducts(products, "grand theft auto", labels))[0]).toBe(
			"GTA V Premium",
		);
		expect(names(searchProducts(products, "rockstr", labels))).toContain(
			"GTA V Premium",
		);
	});

	it("drops weak matches sharing one word with the query", () => {
		expect(names(searchProducts(products, "GTA V Premium", labels))).toEqual([
			"GTA V Premium",
		]);
		expect(names(searchProducts(products, "elden", labels))).not.toContain(
			"Red Dead Redemption 2",
		);
	});
});

describe("Codevault gift cards (add funds)", () => {
	const kw = ["codevault", "wallet", "add funds", "top up", "gift card"];
	const catalog = [
		product("Steam Gift Card 10 EUR", "steam", ["steam wallet", "gift card"]),
		product("Steam Gift Card 50 EUR", "steam", ["steam wallet", "gift card"]),
		product("Amazon Gift Card 25 EUR", "other", ["amazon", "gift card"]),
		product("Codevault Gift Card 10 EUR", "other", kw),
		product("Codevault Gift Card 25 EUR", "other", kw),
		product("Codevault Gift Card 50 EUR", "other", kw),
	];

	it("only lists Codevault cards", () => {
		const names = searchProducts(catalog, "Codevault Gift Card", labels).map(
			(p) => p.name,
		);
		expect(names).toHaveLength(3);
		expect(names.every((n) => n.startsWith("Codevault"))).toBe(true);
	});
});
