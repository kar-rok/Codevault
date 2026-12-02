import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import type { PricedCart } from "@/lib/cart/price";
import { pricedCart, pricedLine } from "../../../../test/cart-fixtures";
import { product } from "../../../../test/catalog-fixtures";

let cart: PricedCart = pricedCart();
vi.mock("@/lib/cart/current", () => ({ currentCart: async () => cart }));
vi.mock("@/lib/catalog", () => ({ viewerCountry: () => "LT" }));
vi.mock("@/lib/orders/inspired", () => ({
	inspiredPicks: async (slugs: string[]) =>
		slugs.length ? [product({ slug: "pick", name: "Pick One" })] : [],
}));
vi.mock("@/app/actions/cart", () => ({
	updateQty: vi.fn(),
	removeFromCart: vi.fn(),
	addToCart: vi.fn(),
}));
vi.mock("next/server", () => ({ connection: async () => {} }));

const { default: CheckoutPage } = await import("./page");
const params = { params: Promise.resolve({ lang: "en" }) } as never;
const show = async () => render(await CheckoutPage(params));

describe("checkout cart page", () => {
	beforeEach(() => {
		cart = pricedCart();
	});

	it("empty cart: empty state and homepage link", async () => {
		await show();
		expect(screen.getByText(en.checkout.emptyTitle)).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: en.checkout.backHome }),
		).toHaveAttribute("href", "/en");
		expect(screen.queryByText(en.checkout.picks)).toBeNull();
	});

	it("filled: lines, summary, proceed, picks", async () => {
		cart = pricedCart([pricedLine({ qty: 2, lineCents: 2000 })]);
		await show();
		expect(screen.getByText("Sold by PixelVault")).toBeInTheDocument();
		expect(screen.getByText("Elden Ring")).toBeInTheDocument();
		const summary = screen.getByRole("region", { name: en.checkout.summary });
		expect(within(summary).getByText("2 products")).toBeInTheDocument();
		expect(within(summary).getByText("--")).toBeInTheDocument();
		expect(within(summary).getAllByText("€20.00").length).toBeGreaterThan(0);
		expect(
			within(summary).getByRole("link", { name: en.checkout.proceed }),
		).toHaveAttribute("href", "/en/checkout/payment");
		expect(
			screen.getByRole("button", { name: en.checkout.apply }),
		).toBeDisabled();
		expect(screen.getByText(en.checkout.picks)).toBeInTheDocument();
		expect(screen.getByText("Pick One")).toBeInTheDocument();
	});

	it("unavailable line blocks proceeding", async () => {
		cart = pricedCart([
			pricedLine(),
			pricedLine({ slug: "gone", available: false, lineCents: 0 }),
		]);
		await show();
		expect(screen.getByText(en.cart.unavailable)).toBeInTheDocument();
		expect(
			screen.queryByRole("link", { name: en.checkout.proceed }),
		).toBeNull();
		expect(
			screen.getByRole("button", { name: en.checkout.proceed }),
		).toBeDisabled();
		expect(screen.getByText(en.checkout.removeUnavailable)).toBeInTheDocument();
	});
});
