import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { createMemorySource } from "@/lib/catalog/memory-source";
import { categories, landing } from "../../../test/catalog-fixtures";
import Home from "./page";

vi.mock("next/navigation", () => ({
	notFound: () => {
		throw new Error("NEXT_NOT_FOUND");
	},
}));

vi.mock("next/server", () => ({ connection: async () => {} }));

const getLanding = vi.fn();
vi.mock("@/lib/catalog", () => ({
	getCatalog: () => ({ getLanding, getCategory: vi.fn() }),
	viewerCountry: () => "LT",
}));
getLanding.mockImplementation((c: string) =>
	createMemorySource({ landing, categories }).getLanding(c),
);

const params = (lang: string) =>
	({ params: Promise.resolve({ lang }) }) as PageProps<"/[lang]">;

const headings = () =>
	screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);

describe("landing page", () => {
	it("renders rows in order with dictionary titles, eGift after top games", async () => {
		render(await Home(params("en")));
		expect(headings()).toEqual([
			en.home.recommended,
			en.home.topGames,
			en.home.eGift,
			en.home.giftCards,
			en.home.upcoming,
			"Fresh from the CMS",
			en.home.genres,
		]);
		expect(getLanding).toHaveBeenCalledWith("LT");
	});

	it("renders product cards from the catalog", async () => {
		render(await Home(params("en")));
		expect(
			screen.getByRole("heading", { name: "Top DB 0" }),
		).toBeInTheDocument();
	});

	it("eGift row links each brand to its category, image-only", async () => {
		render(await Home(params("en")));
		const section = screen
			.getByRole("heading", { name: en.home.eGift })
			.closest("section") as HTMLElement;
		expect(within(section).getByRole("link", { name: "PSN" })).toHaveAttribute(
			"href",
			"/en/store/psn",
		);
		expect(within(section).queryByText(en.card.addToCart)).toBeNull();
	});

	it("Show all links stay localized", async () => {
		render(await Home(params("en")));
		for (const link of screen.getAllByRole("link", { name: en.home.showAll }))
			expect(link.getAttribute("href")).toMatch(/^\/en\//);
	});

	it("propagates backend failure", async () => {
		getLanding.mockRejectedValueOnce(new Error("backend down"));
		await expect(Home(params("en"))).rejects.toThrow("backend down");
	});

	it("rejects unknown locales", async () => {
		await expect(Home(params("de"))).rejects.toThrow("NEXT_NOT_FOUND");
	});
});
