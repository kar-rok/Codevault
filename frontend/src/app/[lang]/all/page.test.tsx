import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { expectNoAxeViolations } from "../../../../test/axe";
import { categories } from "../../../../test/catalog-fixtures";
import SearchPage from "./page";

vi.mock("next/navigation", () => ({
	notFound: () => {
		throw new Error("NEXT_NOT_FOUND");
	},
}));

vi.mock("next/server", () => ({ connection: async () => {} }));

const listProducts = vi.fn();
vi.mock("@/lib/catalog", () => ({
	getCatalog: () => ({ listProducts }),
	viewerCountry: () => "LT",
}));

const all = categories.flatMap((c) => c.products);

beforeEach(() => {
	listProducts.mockReset();
	listProducts.mockResolvedValue(all);
});

const props = (lang: string, text?: string | string[]) =>
	({
		params: Promise.resolve({ lang }),
		searchParams: Promise.resolve(text === undefined ? {} : { text }),
	}) as PageProps<"/[lang]/all">;

describe("search results page", () => {
	it("shows matching products under a heading with the query", async () => {
		const name = all[0].name;
		render(await SearchPage(props("en", name)));
		expect(
			screen.getByRole("heading", { level: 1, name: new RegExp(name) }),
		).toBeInTheDocument();
		expect(screen.getAllByRole("article").length).toBeGreaterThan(0);
		expect(screen.getAllByText(name).length).toBeGreaterThan(0);
		expect(listProducts).toHaveBeenCalledWith("LT");
	});

	it("shows an empty state when nothing matches", async () => {
		render(await SearchPage(props("en", "zzzzqq")));
		expect(
			screen.getByText(en.searchPage.empty.replace("{query}", "zzzzqq")),
		).toBeInTheDocument();
		expect(screen.queryByRole("article")).not.toBeInTheDocument();
	});

	it.each([undefined, "", "el", "   el  "])(
		"asks for more text for %j without asking the catalog",
		async (text) => {
			render(await SearchPage(props("en", text)));
			expect(screen.getByText(en.searchPage.tooShort)).toBeInTheDocument();
			expect(listProducts).not.toHaveBeenCalled();
		},
	);

	it("uses the first value when text repeats", async () => {
		render(await SearchPage(props("en", ["zzzzqq", "elden"])));
		expect(
			screen.getByText(en.searchPage.empty.replace("{query}", "zzzzqq")),
		).toBeInTheDocument();
	});

	it("404s for an unknown language", async () => {
		await expect(SearchPage(props("xx", "elden"))).rejects.toThrow(
			"NEXT_NOT_FOUND",
		);
	});
});

describe("search page accessibility", () => {
	it("has no axe violations with results", async () => {
		const { container } = render(await SearchPage(props("en", all[0].name)));
		// jsdom computes no colours; Lighthouse checks contrast.
		await expectNoAxeViolations(container, { disable: ["color-contrast"] });
	});
});
