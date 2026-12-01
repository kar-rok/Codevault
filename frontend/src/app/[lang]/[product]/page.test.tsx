import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { productPage } from "../../../../test/catalog-fixtures";
import ProductPage from "./page";

vi.mock("next/navigation", () => ({
	notFound: () => {
		throw new Error("NEXT_NOT_FOUND");
	},
}));

vi.mock("next/server", () => ({ connection: async () => {} }));

const getProduct = vi.fn();
vi.mock("@/lib/catalog", () => ({
	getCatalog: () => ({ getProduct, getLanding: vi.fn(), getCategory: vi.fn() }),
	viewerCountry: () => "LT",
}));

beforeEach(() => {
	getProduct.mockReset();
	getProduct.mockResolvedValue(productPage());
});

const params = (lang: string, product: string) =>
	({
		params: Promise.resolve({ lang, product }),
	}) as PageProps<"/[lang]/[product]">;

describe("product page route", () => {
	it("loads the product for the viewer", async () => {
		render(await ProductPage(params("en", "elden-ring-pc-steam-key-global")));
		expect(
			screen.getByRole("heading", { level: 1, name: "Elden Ring" }),
		).toBeInTheDocument();
		expect(getProduct).toHaveBeenCalledWith(
			"elden-ring-pc-steam-key-global",
			"LT",
		);
	});

	it.each(["store", "login", "Elden", "a--b", "a".repeat(129)])(
		"404s for %s without asking the catalog",
		async (slug) => {
			await expect(ProductPage(params("en", slug))).rejects.toThrow(
				"NEXT_NOT_FOUND",
			);
			expect(getProduct).not.toHaveBeenCalled();
		},
	);

	it("404s for an unknown locale", async () => {
		await expect(ProductPage(params("xx", "elden-ring"))).rejects.toThrow(
			"NEXT_NOT_FOUND",
		);
	});

	it("404s when the catalog has no such product", async () => {
		getProduct.mockResolvedValue(null);
		await expect(ProductPage(params("en", "nope"))).rejects.toThrow(
			"NEXT_NOT_FOUND",
		);
	});
});
