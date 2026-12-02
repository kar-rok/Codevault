import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { pricedCart, pricedLine } from "../../../test/cart-fixtures";
import { MiniCart } from "./MiniCart";

const trigger = () =>
	screen.getByRole("button", { name: new RegExp(en.cart.open) });

describe("MiniCart", () => {
	it("empty: no badge, empty copy", async () => {
		render(<MiniCart cart={pricedCart()} lang="en" labels={en.cart} />);
		expect(trigger()).toHaveAttribute("aria-expanded", "false");
		expect(trigger()).not.toHaveTextContent(/\d/);
		await userEvent.click(trigger());
		expect(screen.getByText(en.cart.emptyTitle)).toBeInTheDocument();
		expect(screen.getByText(en.cart.emptyText)).toBeInTheDocument();
	});

	it("filled: badge, lines, total, view cart; notes", async () => {
		const cart = pricedCart([
			pricedLine({ qty: 3, lineCents: 3000 }),
			pricedLine({
				slug: "gone",
				name: "Gone",
				available: false,
				lineCents: 0,
			}),
			pricedLine({
				slug: "lock",
				name: "Locked",
				compatible: false,
				seller: "B",
			}),
		]);
		render(<MiniCart cart={cart} lang="en" labels={en.cart} />);
		expect(trigger()).toHaveTextContent("4");
		await userEvent.click(trigger());
		const panel = screen.getByRole("dialog", { name: en.cart.title });
		expect(within(panel).getByText("Elden Ring")).toBeInTheDocument();
		expect(within(panel).getByText("€30.00")).toBeInTheDocument();
		expect(within(panel).getByText("€40.00")).toBeInTheDocument();
		expect(within(panel).getByText(en.cart.unavailable)).toBeInTheDocument();
		expect(within(panel).getByText(en.cart.incompatible)).toBeInTheDocument();
		expect(
			within(panel).getByRole("link", { name: en.cart.viewCart }),
		).toHaveAttribute("href", "/en/checkout");
	});

	it("Escape closes and returns focus", async () => {
		render(<MiniCart cart={pricedCart()} lang="en" labels={en.cart} />);
		await userEvent.click(trigger());
		fireEvent.keyDown(document, { key: "Escape" });
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(trigger()).toHaveFocus();
	});
});
