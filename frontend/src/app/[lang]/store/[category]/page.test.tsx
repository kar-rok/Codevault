import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { createMemorySource } from "@/lib/catalog/memory-source";
import { expectNoAxeViolations } from "../../../../../test/axe";
import { categories, landing } from "../../../../../test/catalog-fixtures";
import CategoryPage from "./page";

vi.mock("next/navigation", () => ({
	notFound: () => {
		throw new Error("NEXT_NOT_FOUND");
	},
}));

vi.mock("next/server", () => ({ connection: async () => {} }));

const getCategory = vi.fn();
vi.mock("@/lib/catalog", () => ({
	getCatalog: () => ({ getCategory, getLanding: vi.fn() }),
	viewerCountry: () => "LT",
}));

beforeEach(() => {
	getCategory.mockReset();
	getCategory.mockImplementation((slug: string, c: string) =>
		createMemorySource({ landing, categories }).getCategory(slug, c),
	);
});

const params = (lang: string, category: string) =>
	({
		params: Promise.resolve({ lang, category }),
	}) as PageProps<"/[lang]/store/[category]">;

describe("category page", () => {
	it("renders the title and a card per product", async () => {
		render(await CategoryPage(params("en", "games")));
		expect(
			screen.getByRole("heading", { level: 1, name: "Games" }),
		).toBeInTheDocument();
		expect(screen.getAllByRole("article")).toHaveLength(2);
		expect(getCategory).toHaveBeenCalledWith("games", "LT");
	});

	it("shows an empty state", async () => {
		render(await CategoryPage(params("en", "empty")));
		expect(screen.getByText(en.category.empty)).toBeInTheDocument();
	});

	it.each(["login", "cart", "en", "Steam", "steam-", "a".repeat(65)])(
		"404s for %s without asking the catalog",
		async (slug) => {
			await expect(CategoryPage(params("en", slug))).rejects.toThrow(
				"NEXT_NOT_FOUND",
			);
			expect(getCategory).not.toHaveBeenCalled();
		},
	);

	it("404s when the catalog has no such category", async () => {
		await expect(CategoryPage(params("en", "nope"))).rejects.toThrow(
			"NEXT_NOT_FOUND",
		);
	});

	it("404s for unknown locales", async () => {
		await expect(CategoryPage(params("de", "games"))).rejects.toThrow(
			"NEXT_NOT_FOUND",
		);
	});

	it("propagates backend failure", async () => {
		getCategory.mockRejectedValueOnce(new Error("backend down"));
		await expect(CategoryPage(params("en", "games"))).rejects.toThrow(
			"backend down",
		);
	});
});

describe("category page accessibility", () => {
	it("has no axe violations", async () => {
		const { container } = render(await CategoryPage(params("en", "games")));
		// jsdom computes no colours; Lighthouse checks contrast.
		await expectNoAxeViolations(container, { disable: ["color-contrast"] });
	});
});
