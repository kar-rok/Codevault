import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { mockProducts } from "@/lib/mock/landing";
import { ProductCard } from "./ProductCard";

const base = { id: "p1", platform: "steam" as const, discount: 42 };

describe("ProductCard", () => {
	it("shows compatible region in success colour", () => {
		render(
			<ProductCard
				product={{ ...base, compatible: true }}
				labels={en.card}
				platformLabel="Steam"
			/>,
		);
		expect(screen.getByText(en.card.compatible)).toHaveClass("text-success");
	});

	it("shows incompatible region in danger colour", () => {
		render(
			<ProductCard
				product={{ ...base, compatible: false }}
				labels={en.card}
				platformLabel="Steam"
			/>,
		);
		expect(screen.getByText(en.card.incompatible)).toHaveClass("text-danger");
	});

	it("renders discount, cashback, actions and hidden skeletons", () => {
		const { container } = render(
			<ProductCard
				product={{ ...base, compatible: true }}
				labels={en.card}
				platformLabel="Steam"
			/>,
		);
		expect(screen.getByText("-42%")).toBeInTheDocument();
		expect(screen.getByText(en.card.cashback)).toHaveClass("text-success");
		expect(
			screen.getByRole("button", { name: en.card.addToCart }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: en.card.viewOffers }),
		).toBeInTheDocument();
		expect(
			container.querySelectorAll("[data-skeleton]").length,
		).toBeGreaterThan(0);
		for (const el of container.querySelectorAll("[data-skeleton]")) {
			expect(el).toHaveAttribute("aria-hidden", "true");
		}
	});
});

describe("mockProducts", () => {
	it("marks every third product incompatible", () => {
		expect(mockProducts(6, 0).filter((p) => !p.compatible)).toHaveLength(2);
	});

	it("reveals actions on keyboard focus", () => {
		const { container } = render(
			<ProductCard
				product={{ ...base, compatible: true }}
				labels={en.card}
				platformLabel="Steam"
			/>,
		);
		expect(container.querySelector("[data-panel]")?.className).toContain(
			"group-focus-within:-translate-y",
		);
	});

	it("hides actions until hover/focus so taller rows never expose them", () => {
		render(
			<ProductCard
				product={{ ...base, compatible: true }}
				labels={en.card}
				platformLabel="Steam"
			/>,
		);
		const actions = screen.getByRole("button", { name: en.card.addToCart })
			.parentElement as HTMLElement;
		expect(actions.className).toContain("can-hover:opacity-0");
		expect(actions.className).toContain("can-hover:group-hover:opacity-100");
	});
});
