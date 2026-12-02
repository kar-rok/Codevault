import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import type { PricedCart } from "@/lib/cart/price";
import { pricedCart, pricedLine } from "../../../../../test/cart-fixtures";

let cart: PricedCart = pricedCart();
vi.mock("@/lib/cart/current", () => ({ currentCart: async () => cart }));
vi.mock("@/app/actions/cart", () => ({
	updateQty: vi.fn(),
	removeFromCart: vi.fn(),
}));
vi.mock("@/app/actions/pay", () => ({ payOrder: vi.fn() }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({
	redirect: (to: string) => {
		throw new Error(`REDIRECT ${to}`);
	},
}));

const { default: PaymentPage } = await import("./page");
const p = en.checkout.payment;
const show = async (error?: string) =>
	render(
		await PaymentPage({
			params: Promise.resolve({ lang: "en" }),
			searchParams: Promise.resolve(error ? { error } : {}),
		} as never),
	);
const cont = () => screen.getByRole("button", { name: p.continue });

describe("payment page", () => {
	beforeEach(() => {
		cart = pricedCart([pricedLine()]);
	});

	it("empty or unavailable cart redirects to the cart", async () => {
		cart = pricedCart();
		await expect(show()).rejects.toThrow("REDIRECT /en/checkout");
		cart = pricedCart([pricedLine({ available: false, lineCents: 0 })]);
		await expect(show()).rejects.toThrow("REDIRECT /en/checkout");
	});

	it("carries a one-time nonce", async () => {
		const { container } = await show();
		expect(
			container.querySelector('input[name="nonce"]')?.getAttribute("value"),
		).toMatch(/^[\w-]{16,}$/);
	});

	it("lists methods, wallet disabled, fee -- until picked", async () => {
		await show();
		expect(
			screen.getByRole("radio", { name: /Codevault Wallet/ }),
		).toBeDisabled();
		expect(screen.getByRole("radio", { name: /PayPal/ })).toBeEnabled();
		expect(screen.getByText("--")).toBeInTheDocument();
		expect(
			screen.getByText("Payment collected on behalf of PixelVault"),
		).toBeInTheDocument();
		expect(cont()).toBeDisabled();
	});

	it("card needs all four fields", async () => {
		await show();
		await userEvent.click(
			screen.getByRole("radio", { name: /Credit or debit card/ }),
		);
		expect(cont()).toBeDisabled();
		await userEvent.type(
			screen.getByLabelText(p.cardNumber),
			"4242 4242 4242 4242",
		);
		await userEvent.type(screen.getByLabelText(p.cardName), "Test User");
		await userEvent.type(screen.getByLabelText(p.cardExp), "12/30");
		expect(cont()).toBeDisabled();
		await userEvent.type(screen.getByLabelText(p.cardCvc), "123");
		expect(cont()).toBeEnabled();
		expect(screen.getByText(p.secure)).toBeInTheDocument();
	});

	it("PayPal fee updates the total", async () => {
		await show();
		await userEvent.click(screen.getByRole("radio", { name: /PayPal/ }));
		const summary = screen.getByRole("region", { name: en.checkout.summary });
		expect(within(summary).getByText("€0.85")).toBeInTheDocument();
		expect(within(summary).getByText("€10.85")).toBeInTheDocument();
		expect(cont()).toBeEnabled();
	});

	it("multiple sellers wording", async () => {
		cart = pricedCart([pricedLine(), pricedLine({ seller: "B" })]);
		await show();
		expect(
			screen.getByText("Payment collected on behalf of multiple sellers"),
		).toBeInTheDocument();
	});

	it.each([
		["card", p.errorCard],
		["declined", p.errorDeclined],
	])("error=%s shows a dismissible box", async (error, title) => {
		await show(error);
		const alert = screen.getByRole("alert");
		expect(alert).toHaveTextContent(title);
		await userEvent.click(
			within(alert).getByRole("button", { name: p.dismiss }),
		);
		expect(screen.queryByRole("alert")).toBeNull();
	});
});
