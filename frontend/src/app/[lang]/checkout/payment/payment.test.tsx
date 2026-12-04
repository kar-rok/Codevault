import {
	cleanup,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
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
let short: { slug: string; vendor: string; available: number }[] = [];
let session: { id: string; email: string; name: string } | null = null;
const jar = new Map<string, string>();
const holdCart = vi.fn(async () => ({ holdId: "h-aaaaaaaaaaaa", short }));
vi.mock("@/lib/orders/backend", () => ({ HOLD_COOKIE: "cv_hold", holdCart }));
vi.mock("@/lib/cart", () => ({
	getCart: async () =>
		cart.lines.map(({ slug, vendor, qty }) => ({ slug, vendor, qty })),
}));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session }));
vi.mock("next/headers", () => ({
	cookies: async () => ({
		get: (n: string) => (jar.has(n) ? { value: jar.get(n) } : undefined),
		set: (n: string, v: string) => jar.set(n, v),
	}),
}));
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
		short = [];
		session = null;
		jar.clear();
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

	it("holds the cart on load and remembers the hold", async () => {
		await show();
		await waitFor(() => expect(jar.get("cv_hold")).toBe("h-aaaaaaaaaaaa"));
		expect(holdCart).toHaveBeenCalledWith([
			{ slug: "elden-ring", vendor: "PixelVault", qty: 1 },
		]);
	});

	it("short stock shows per line and keeps Continue disabled", async () => {
		cart = pricedCart([pricedLine({ qty: 3 }), pricedLine({ slug: "hades" })]);
		short = [
			{ slug: "elden-ring", vendor: "PixelVault", available: 1 },
			{ slug: "hades", vendor: "PixelVault", available: 0 },
		];
		await show();
		expect(
			await screen.findByText("Only 1 left from PixelVault"),
		).toBeInTheDocument();
		expect(screen.getByText(p.outOfStock)).toBeInTheDocument();
		await userEvent.type(screen.getByLabelText(p.email), "g@example.com");
		await userEvent.click(screen.getByRole("radio", { name: /PayPal/ }));
		expect(cont()).toBeDisabled();
	});

	it("guests must give an email; accounts don't see the field", async () => {
		await show();
		await userEvent.click(screen.getByRole("radio", { name: /PayPal/ }));
		expect(cont()).toBeDisabled();
		await userEvent.type(screen.getByLabelText(p.email), "g@example.com");
		await waitFor(() => expect(cont()).toBeEnabled());
		cleanup();
		session = { id: "user-u", email: "u@example.com", name: "u" };
		await show();
		expect(screen.queryByLabelText(p.email)).toBeNull();
		await userEvent.click(screen.getByRole("radio", { name: /PayPal/ }));
		await waitFor(() => expect(cont()).toBeEnabled());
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
		session = { id: "user-u", email: "u@example.com", name: "u" };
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
		session = { id: "user-u", email: "u@example.com", name: "u" };
		await show();
		await userEvent.click(screen.getByRole("radio", { name: /PayPal/ }));
		await waitFor(() => expect(cont()).toBeEnabled());
		const summary = screen.getByRole("region", { name: en.checkout.summary });
		expect(within(summary).getByText("€0.85")).toBeInTheDocument();
		expect(within(summary).getByText("€10.85")).toBeInTheDocument();
		expect(cont()).toBeEnabled();
	});

	it("multiple vendors wording", async () => {
		cart = pricedCart([pricedLine(), pricedLine({ vendor: "B" })]);
		await show();
		expect(
			screen.getByText("Payment collected on behalf of multiple sellers"),
		).toBeInTheDocument();
	});

	it.each([
		["card", p.errorCard],
		["declined", p.errorDeclined],
		["stock", p.errorStock],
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
