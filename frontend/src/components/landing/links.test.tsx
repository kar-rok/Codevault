import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CategoryNav } from "@/components/layout/CategoryNav";
import { MobileMenu } from "@/components/layout/MobileMenu";
import { SiteFooter } from "@/components/layout/SiteFooter";
import en from "@/i18n/dictionaries/en.json";
import { BrandTile } from "./BrandTile";
import { CategoryStrip } from "./CategoryStrip";

vi.mock("next/navigation", () => ({ usePathname: () => "/en" }));

// The categories the store really has: the seed's categories insert.
const seed = readFileSync(
	resolve(process.cwd(), "../backend/db/seed/seed.sql"),
	"utf8",
);
const insert = seed.slice(
	seed.indexOf("INSERT INTO categories"),
	seed.indexOf(";", seed.indexOf("INSERT INTO categories")),
);
const seeded = new Set(
	[...insert.matchAll(/\('([a-z0-9-]+)'/g)].map((m) => m[1]),
);

// Pages that exist outside the catalog.
const appPages = new Set(["/en/account/tickets"]);

const live = (href: string) => {
	const store = href.match(/^\/en\/store\/([a-z0-9-]+)$/);
	return store ? seeded.has(store[1]) : appPages.has(href);
};

const hrefs = () =>
	screen.queryAllByRole("link").map((a) => a.getAttribute("href") ?? "");

describe("category links", () => {
	it("reads the seeded categories", () => {
		expect(seeded.has("games")).toBe(true);
		expect(seeded.size).toBeGreaterThan(10);
	});

	it.each([
		["CategoryNav", () => <CategoryNav nav={en.nav} lang="en" />],
		[
			"CategoryStrip",
			() => (
				<CategoryStrip items={en.categories} labels={en.carousel} lang="en" />
			),
		],
		["SiteFooter", () => <SiteFooter dict={en} lang="en" />],
		[
			"BrandTile",
			() => (
				<BrandTile
					brand={{ slug: "psn", title: "PSN", imageKey: null }}
					lang="en"
				/>
			),
		],
	])("%s links only to pages that exist", (_, ui) => {
		render(ui());
		for (const href of hrefs()) expect(href, href).toSatisfy(live);
	});

	it("placeholders without a page are not shown at all", () => {
		render(
			<>
				<CategoryNav nav={en.nav} lang="en" />
				<SiteFooter dict={en} lang="en" />
			</>,
		);
		for (const label of ["Categories", "Giveaway", "About us", "FAQ"])
			expect(screen.queryByText(label), label).toBeNull();
		expect(screen.getByRole("link", { name: "Software" })).toHaveAttribute(
			"href",
			"/en/store/software",
		);
		expect(
			screen.getByRole("link", { name: "Create a ticket" }),
		).toHaveAttribute("href", "/en/account/tickets");
	});

	it("mobile menu links only to pages that exist", async () => {
		render(<MobileMenu labels={en.header} nav={en.nav} lang="en" />);
		screen.getByRole("button", { name: en.header.menu }).click();
		await screen.findByRole("dialog");
		const store = hrefs().filter((h) => h.startsWith("/en/store/"));
		expect(store.length).toBeGreaterThan(0);
		for (const href of store) expect(href, href).toSatisfy(live);
	});
});
