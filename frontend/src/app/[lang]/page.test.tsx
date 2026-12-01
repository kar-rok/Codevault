import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import Home from "./page";

vi.mock("next/navigation", () => ({
	notFound: () => {
		throw new Error("NEXT_NOT_FOUND");
	},
}));

const params = (lang: string) =>
	({ params: Promise.resolve({ lang }) }) as PageProps<"/[lang]">;

describe("landing page", () => {
	it("renders every section title", async () => {
		render(await Home(params("en")));
		for (const title of [
			"Recommended for you",
			"Top games",
			"Best selling eGift Cards",
			"Best selling gift cards",
			"Upcoming games",
			"Categories",
		]) {
			expect(
				screen.getByRole("heading", { level: 2, name: title }),
			).toBeInTheDocument();
		}
	});

	it("has five localized Show all links", async () => {
		render(await Home(params("en")));
		const links = screen.getAllByRole("link", { name: en.home.showAll });
		expect(links).toHaveLength(5);
		for (const link of links)
			expect(link.getAttribute("href")).toMatch(/^\/en\//);
	});

	it("eGift row is image-only", async () => {
		render(await Home(params("en")));
		const section = screen
			.getByRole("heading", { name: en.home.eGift })
			.closest("section") as HTMLElement;
		expect(within(section).queryByText(en.card.addToCart)).toBeNull();
	});

	it("rejects unknown locales", async () => {
		await expect(Home(params("de"))).rejects.toThrow("NEXT_NOT_FOUND");
	});
});
