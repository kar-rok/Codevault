import { beforeEach, describe, expect, it, vi } from "vitest";
import { offer, productPage } from "../../../test/catalog-fixtures";

const lines: { slug: string; vendor: string; qty: number }[] = [];
vi.mock("@/lib/cart", () => ({
	addLine: vi.fn(async (slug: string, vendor: string) => {
		lines.push({ slug, vendor, qty: 1 });
	}),
	getCart: vi.fn(async () => lines),
	setQty: vi.fn(async () => {}),
	removeLine: vi.fn(async () => {}),
}));
vi.mock("@/lib/catalog", () => ({
	viewerCountry: () => "LT",
	getCatalog: () => ({
		getProduct: async (slug: string) =>
			slug === "missing"
				? null
				: productPage({
						recommended: [offer({ vendorName: "Top" })],
						others: [offer({ vendorName: "Other" })],
					}),
	}),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
	redirect: (to: string) => {
		throw new Error(`REDIRECT ${to}`);
	},
}));

const { addToCart } = await import("./cart");

describe("addToCart", () => {
	beforeEach(() => {
		lines.length = 0;
	});
	it("null vendor adds the featured offer", async () => {
		expect(await addToCart("x", null, "modal", "en")).toEqual({ count: 1 });
		expect(lines[0]).toMatchObject({ slug: "x", vendor: "Top" });
	});
	it("adds a named existing vendor", async () => {
		await addToCart("x", "Other", "modal", "en");
		expect(lines[0].vendor).toBe("Other");
	});
	it("ignores unknown vendors and products", async () => {
		expect(await addToCart("x", "Nope", "modal", "en")).toEqual({ count: 0 });
		expect(await addToCart("missing", null, "modal", "en")).toEqual({
			count: 0,
		});
		expect(lines).toEqual([]);
	});
	it("buy mode redirects to checkout", async () => {
		await expect(addToCart("x", "Top", "buy", "en")).rejects.toThrow(
			"REDIRECT /en/checkout",
		);
		expect(lines).toHaveLength(1);
	});
});
