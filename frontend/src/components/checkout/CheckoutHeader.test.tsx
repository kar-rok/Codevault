import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { CheckoutHeader } from "./CheckoutHeader";
import { checkoutStep } from "./steps";

describe("CheckoutHeader", () => {
	it("logo, steps with current marked, locale; no search", () => {
		render(<CheckoutHeader dict={en} lang="en" step={2} />);
		expect(screen.getByRole("link", { name: en.header.home })).toHaveAttribute(
			"href",
			"/en",
		);
		const current = screen.getByText(en.checkout.steps.payment).closest("li");
		expect(current).toHaveAttribute("aria-current", "step");
		expect(
			screen.getByText(en.checkout.steps.cart).closest("li"),
		).toHaveAttribute("data-done");
		expect(screen.getByText(en.header.locale)).toBeInTheDocument();
		expect(screen.queryByRole("searchbox")).toBeNull();
	});

	it("maps paths to steps", () => {
		expect(checkoutStep("/en/checkout", "en")).toBe(1);
		expect(checkoutStep("/en/checkout/payment?error=card", "en")).toBe(2);
		expect(checkoutStep("/en/checkout/provider", "en")).toBe(2);
		expect(checkoutStep("/en/checkout/complete/o-1", "en")).toBe(3);
		expect(checkoutStep("/en/checkouts", "en")).toBeNull();
		expect(checkoutStep("/en/elden-ring", "en")).toBeNull();
	});
});
