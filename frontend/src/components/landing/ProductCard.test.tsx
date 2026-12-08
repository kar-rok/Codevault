import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { expectNoAxeViolations } from "../../../test/axe";
import { product } from "../../../test/catalog-fixtures";
import { ProductCard } from "./ProductCard";

const renderCard = (overrides = {}) =>
	render(
		<ProductCard
			product={product(overrides)}
			labels={en.card}
			platformLabel="Steam"
			href="/en/elden-ring-pc-steam-key-global"
		/>,
	);

describe("ProductCard", () => {
	it("shows name, prices, discount and region", () => {
		renderCard({ regionLabel: "Europe" });
		expect(screen.getByRole("heading", { name: "Elden Ring" })).toBeVisible();
		expect(screen.getByText("€10.18").tagName).toBe("S");
		expect(screen.getByText("€8.65")).toBeInTheDocument();
		expect(screen.getByText("-15%")).toBeInTheDocument();
		expect(screen.getByText("Europe")).toBeInTheDocument();
	});

	it("hides original price and discount when there's no sale", () => {
		renderCard({ discountPercent: 0, final: "€10.18" });
		expect(screen.getAllByText("€10.18")).toHaveLength(1);
		expect(screen.queryByText(/^-\d+%$/)).toBeNull();
	});

	it("shows compatible region in success colour", () => {
		renderCard({ compatible: true });
		expect(screen.getByText("GLOBAL")).toHaveClass("text-success");
	});

	it("shows incompatible region in danger colour", () => {
		renderCard({ compatible: false });
		expect(screen.getByText(en.card.incompatible)).toHaveClass("text-danger");
	});

	it("renders cashback, actions and a hidden image placeholder", () => {
		const { container } = renderCard();
		expect(screen.getByText(en.card.cashback)).toHaveClass("text-success");
		expect(
			screen.getByRole("button", { name: en.card.addToCart }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: en.card.viewOffers }),
		).toBeInTheDocument();
		for (const el of container.querySelectorAll("[data-skeleton]")) {
			expect(el).toHaveAttribute("aria-hidden", "true");
		}
	});

	it("reveals actions on keyboard focus", () => {
		const { container } = renderCard();
		expect(container.querySelector("[data-panel]")?.className).toContain(
			"group-focus-within:-translate-y",
		);
	});

	it("hides actions until hover/focus so taller rows never expose them", () => {
		renderCard();
		const actions = screen.getByRole("button", { name: en.card.addToCart })
			.parentElement as HTMLElement;
		expect(actions.className).toContain("can-hover:opacity-0");
		expect(actions.className).toContain("can-hover:group-hover:opacity-100");
	});

	it("links the title to the product page", () => {
		renderCard();
		expect(screen.getByRole("link", { name: "Elden Ring" })).toHaveAttribute(
			"href",
			"/en/elden-ring-pc-steam-key-global",
		);
	});

	it("labels the price as the cheapest offer", () => {
		renderCard();
		expect(screen.getByText(en.card.from)).toBeInTheDocument();
	});

	it("links View offers to the product page and keeps Add to cart a button", () => {
		renderCard();
		expect(
			screen.getByRole("link", { name: en.card.viewOffers }),
		).toHaveAttribute("href", "/en/elden-ring-pc-steam-key-global");
		expect(
			screen.getByRole("button", { name: en.card.addToCart }),
		).toBeInTheDocument();
	});

	it("makes the whole card a click target via the title link", () => {
		renderCard();
		const title = screen.getByRole("link", { name: "Elden Ring" });
		expect(title.className).toContain("before:absolute");
		expect(title.className).toContain("before:inset-0");
		// The cover sits outside the panel, so it links on its own (hidden
		// from assistive tech: the title link already announces it).
		const cover = screen
			.getByRole("article")
			.querySelector('a[aria-hidden="true"]');
		expect(cover).toHaveAttribute("href", "/en/elden-ring-pc-steam-key-global");
		expect(cover).toHaveAttribute("tabindex", "-1");
	});

	it("shows the cover named after the product when it has an image key", () => {
		const { container } = renderCard({ imageKey: "covers/elden-ring.webp" });
		const img = container.querySelector("img");
		expect(img).toHaveAttribute("alt", "Elden Ring");
		expect(img?.getAttribute("src")).toContain("covers/elden-ring.webp");
	});

	it("renders no image without an image key", () => {
		const { container } = renderCard({ imageKey: null });
		expect(container.querySelector("img")).toBeNull();
	});

	it("lets clicks on the platform strip reach the cover link", () => {
		renderCard();
		expect(
			screen.getByText("Steam").closest("[data-platform-strip]"),
		).toHaveClass("pointer-events-none");
	});

	it("lets clicks around the actions reach the card link", () => {
		renderCard();
		const actions = screen
			.getByRole("button", { name: en.card.addToCart })
			.closest("[data-actions]");
		expect(actions).toHaveClass("pointer-events-none");
		for (const el of actions?.children ?? []) {
			expect(el).toHaveClass("pointer-events-auto");
		}
	});
});

describe("ProductCard accessibility", () => {
	it("has no axe violations", async () => {
		const { container } = renderCard();
		// jsdom computes no colours; Lighthouse checks contrast.
		await expectNoAxeViolations(container, { disable: ["color-contrast"] });
	});
});
