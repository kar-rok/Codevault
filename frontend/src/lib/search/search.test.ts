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

function product(name: string, platform: Platform = "steam"): ProductView {
	return {
		slug: name.toLowerCase().replaceAll(" ", "-"),
		name,
		type: "digital_key",
		platform,
		imageUrl: null,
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
});
