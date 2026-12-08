import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { AddToCartButton } from "./AddToCartButton";

const addToCart = vi.fn();
vi.mock("@/app/actions/cart", () => ({
	addToCart: (...a: unknown[]) => addToCart(...a),
}));

describe("AddToCartButton", () => {
	beforeEach(() => {
		document.documentElement.lang = "en";
		addToCart.mockReset().mockResolvedValue({ ok: true, count: 2 });
	});

	it("does nothing when disabled", async () => {
		render(
			<AddToCartButton slug="x" vendor="S" mode="buy" disabled>
				Buy
			</AddToCartButton>,
		);
		const button = screen.getByRole("button", { name: "Buy" });
		expect(button).toBeDisabled();
		await userEvent.click(button);
		expect(addToCart).not.toHaveBeenCalled();
	});

	it("modal mode adds and opens Added to cart", async () => {
		render(
			<AddToCartButton slug="x" vendor="S" mode="modal" labels={en.card.added}>
				Add
			</AddToCartButton>,
		);
		await userEvent.click(screen.getByRole("button", { name: "Add" }));
		expect(addToCart).toHaveBeenCalledWith("x", "S", "modal", "en", false);
		const dialog = await screen.findByRole("dialog", {
			name: en.card.added.title,
		});
		expect(dialog).toHaveTextContent("You have 2 items in your cart");
		// Portaled: product-card actions are hidden off hover, the modal isn't.
		expect(dialog.parentElement).toBe(document.body);
		expect(
			screen.getByRole("link", { name: en.card.added.viewCart }),
		).toHaveAttribute("href", "/en/checkout");
		await userEvent.click(
			screen.getByRole("button", { name: en.card.added.continue }),
		);
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("buy mode passes buy and shows no modal", async () => {
		render(
			<AddToCartButton slug="x" vendor={null} mode="buy">
				Buy
			</AddToCartButton>,
		);
		await userEvent.click(screen.getByRole("button", { name: "Buy" }));
		expect(addToCart).toHaveBeenCalledWith("x", null, "buy", "en", false);
		expect(screen.queryByRole("dialog")).toBeNull();
	});
});
