import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CategoryNav } from "@/components/layout/CategoryNav";
import { SiteFooter } from "@/components/layout/SiteFooter";
import en from "@/i18n/dictionaries/en.json";
import { BrandTile } from "./BrandTile";
import { CategoryStrip } from "./CategoryStrip";
import { GenreGrid } from "./GenreGrid";

vi.mock("next/navigation", () => ({ usePathname: () => "/en" }));

// Every category link points under /store.
describe("category links", () => {
	it.each([
		["CategoryNav", () => <CategoryNav nav={en.nav} lang="en" />],
		[
			"CategoryStrip",
			() => (
				<CategoryStrip items={en.categories} labels={en.carousel} lang="en" />
			),
		],
		[
			"GenreGrid",
			() => (
				<GenreGrid genres={en.genres} loadMore={en.home.loadMore} lang="en" />
			),
		],
		["SiteFooter", () => <SiteFooter dict={en} lang="en" />],
		[
			"BrandTile",
			() => (
				<BrandTile
					brand={{ slug: "psn", title: "PSN", imageUrl: "/b.png" }}
					lang="en"
				/>
			),
		],
	])("%s", (_, ui) => {
		render(ui());
		const hrefs = screen
			.getAllByRole("link")
			.map((a) => a.getAttribute("href") ?? "");
		expect(hrefs.length).toBeGreaterThan(0);
		for (const href of hrefs) expect(href).toMatch(/^\/en\/store\/[a-z0-9-]+$/);
	});
});
