import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import type { PricedCart } from "@/lib/cart/price";
import { Summary } from "./Summary";

const cart = (count: number): PricedCart => ({
	lines: [],
	count,
	subtotalCents: 1000,
	hasUnavailable: false,
	vendors: [],
});

describe("Summary", () => {
	it("singular for one product", () => {
		render(<Summary cart={cart(1)} feeCents={null} labels={en.checkout} />);
		expect(screen.getByText("1 product")).toBeInTheDocument();
	});

	it("plural otherwise", () => {
		render(<Summary cart={cart(3)} feeCents={null} labels={en.checkout} />);
		expect(screen.getByText("3 products")).toBeInTheDocument();
	});
});
