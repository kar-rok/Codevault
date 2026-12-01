import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { product } from "../../../test/catalog-fixtures";
import { ProductCard } from "./ProductCard";

const renderCard = (overrides = {}) =>
	render(
		<ProductCard
			product={product(overrides)}
			labels={en.card}
			platformLabel="Steam"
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
			screen.getByRole("button", { name: en.card.viewOffers }),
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
});
