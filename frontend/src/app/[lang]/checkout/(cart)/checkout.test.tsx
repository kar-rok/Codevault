import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import type { PricedCart } from "@/lib/cart/price";
import { expectNoAxeViolations } from "../../../../../test/axe";
import { pricedCart, pricedLine } from "../../../../../test/cart-fixtures";
import { product } from "../../../../../test/catalog-fixtures";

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
vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));
type Discount = Awaited<
	ReturnType<typeof import("@/lib/checkout/discount").cartDiscount>
>;
let discount: Discount = null;
vi.mock("@/lib/checkout/discount", async (real) => ({
	...(await real<typeof import("@/lib/checkout/discount")>()),
	cartDiscount: async () => discount,
}));
const { applyDiscount, removeDiscount } = vi.hoisted(() => ({
	applyDiscount: vi.fn(),
	removeDiscount: vi.fn(),
}));
vi.mock("@/app/actions/discount", () => ({ applyDiscount, removeDiscount }));

const { default: CheckoutPage } = await import("./page");
const params = { params: Promise.resolve({ lang: "en" }) } as never;
const show = async () => render(await CheckoutPage(params));

describe("checkout cart page", () => {
	beforeEach(() => {
		cart = pricedCart();
		discount = null;
	});

	it("empty cart: empty state and homepage link", async () => {
		await show();
		expect(screen.getByText(en.checkout.emptyTitle)).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: en.checkout.backHome }),
		).toHaveAttribute("href", "/en");
		expect(screen.queryByText(en.checkout.picks)).toBeNull();
	});

	it("items and summary sit on panels", async () => {
		cart = pricedCart([pricedLine()]);
		await show();
		expect(
			screen.getByText("Sold by PixelVault").closest(".panel"),
		).not.toBeNull();
		expect(
			screen
				.getByRole("heading", { name: en.checkout.summary })
				.closest(".panel"),
		).not.toBeNull();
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
		).toBeEnabled();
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

describe("discount codes", () => {
	const c = en.checkout;
	beforeEach(() => {
		cart = pricedCart([pricedLine({ qty: 2, lineCents: 2000 })]);
		discount = null;
		applyDiscount.mockReset();
	});

	it("applies WELCOME10 and shows the new total", async () => {
		discount = {
			code: "WELCOME10",
			quote: {
				discountCents: 200,
				subtotalCents: 2000,
				minPurchaseCents: 2000,
				reason: "",
			},
		};
		await show();
		const summary = screen.getByRole("region", { name: c.summary });
		expect(within(summary).getByText(c.discountLine)).toBeInTheDocument();
		expect(within(summary).getByText("−€2.00")).toBeInTheDocument();
		expect(within(summary).getByText("€18.00")).toBeInTheDocument();
		expect(
			screen.getByText(
				c.discountApplied
					.replace("{code}", "WELCOME10")
					.replace("{amount}", "€2.00"),
			),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: c.discountRemoveLabel }),
		).toBeInTheDocument();
	});

	it("drops the discount when the cart falls under the minimum", async () => {
		cart = pricedCart([pricedLine({ qty: 1, lineCents: 1000 })]);
		discount = {
			code: "WELCOME10",
			quote: {
				discountCents: 0,
				subtotalCents: 1000,
				minPurchaseCents: 2000,
				reason: "min_purchase",
			},
		};
		await show();
		const summary = screen.getByRole("region", { name: c.summary });
		expect(within(summary).queryByText(c.discountLine)).toBeNull();
		expect(within(summary).getAllByText("€10.00")).toHaveLength(2);
		expect(
			screen.getByText(c.discountMinPurchase.replace("{amount}", "€20.00")),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: c.discountRemoveLabel }),
		).toBeInTheDocument();
	});

	it("shows the reason for a refused code", async () => {
		applyDiscount.mockResolvedValue({ reason: "used", minPurchaseCents: 0 });
		await show();
		await userEvent.type(
			screen.getByRole("textbox", { name: c.discountInput }),
			"WELCOME10",
		);
		await act(() =>
			userEvent.click(screen.getByRole("button", { name: c.apply })),
		);
		expect(await screen.findByRole("alert")).toHaveTextContent(c.discountUsed);
		expect(applyDiscount).toHaveBeenCalled();
	});
});

describe("cart page accessibility", () => {
	it("has no axe violations with a line in the cart", async () => {
		cart = pricedCart([pricedLine()]);
		const { container } = await show();
		// jsdom computes no colours; Lighthouse checks contrast.
		await expectNoAxeViolations(container, { disable: ["color-contrast"] });
	});
});
