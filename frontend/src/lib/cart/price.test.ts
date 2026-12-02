import { describe, expect, it, vi } from "vitest";
import type { CatalogSource } from "@/lib/catalog/types";
import { offer, productPage } from "../../../test/catalog-fixtures";
import { priceCart } from "./price";

function catalog() {
	const getProduct = vi.fn(async (slug: string) => {
		if (slug === "gone") return null;
		const page = productPage({
			recommended: [offer({ sellerName: "A", finalCents: 1000 })],
			others: [offer({ sellerName: "B", finalCents: 500 })],
		});
		return {
			...page,
			product: {
				...page.product,
				slug,
				name: `N-${slug}`,
				compatible: slug !== "locked",
			},
		};
	});
	return { getProduct } as unknown as CatalogSource & {
		getProduct: typeof getProduct;
	};
}

describe("priceCart", () => {
	it("sums available lines, one fetch per slug", async () => {
		const c = catalog();
		const cart = await priceCart(
			[
				{ slug: "x", seller: "A", qty: 2 },
				{ slug: "x", seller: "B", qty: 1 },
			],
			"LT",
			c,
		);
		expect(c.getProduct).toHaveBeenCalledTimes(1);
		expect(cart.subtotalCents).toBe(2500);
		expect(cart.count).toBe(3);
		expect(cart.lines[0]).toMatchObject({
			name: "N-x",
			unitCents: 1000,
			lineCents: 2000,
			available: true,
		});
		expect(cart.sellers).toEqual(["A", "B"]);
		expect(cart.hasUnavailable).toBe(false);
	});

	it("marks missing seller or product unavailable", async () => {
		const cart = await priceCart(
			[
				{ slug: "x", seller: "Z", qty: 1 },
				{ slug: "gone", seller: "A", qty: 1 },
				{ slug: "x", seller: "A", qty: 1 },
			],
			"LT",
			catalog(),
		);
		expect(cart.lines.map((l) => l.available)).toEqual([false, false, true]);
		expect(cart.lines[1].name).toBe("gone");
		expect(cart.lines[0].lineCents).toBe(0);
		expect(cart.subtotalCents).toBe(1000);
		expect(cart.count).toBe(1);
		expect(cart.hasUnavailable).toBe(true);
	});

	it("keeps region-locked products available", async () => {
		const cart = await priceCart(
			[{ slug: "locked", seller: "A", qty: 1 }],
			"LT",
			catalog(),
		);
		expect(cart.lines[0]).toMatchObject({ available: true, compatible: false });
	});
});
