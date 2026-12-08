// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { pricedCart, pricedLine } from "../../../test/cart-fixtures";

const orders = { quoteDiscount: vi.fn() };
vi.mock("@/lib/grpc/client", () => ({ ordersClient: () => orders }));
let cookie: string | undefined;
vi.mock("next/headers", () => ({
	cookies: async () => ({
		get: (n: string) =>
			n === "cv_discount" && cookie ? { value: cookie } : undefined,
	}),
}));

const { cartDiscount, quoteDiscount } = await import("./discount");

const lines = [{ slug: "elden-ring", vendor: "PixelVault", qty: 2 }];

describe("quoteDiscount", () => {
	beforeEach(() => {
		orders.quoteDiscount.mockReset();
		cookie = undefined;
	});

	it("asks the backend and keeps only known reasons", async () => {
		orders.quoteDiscount.mockResolvedValue({
			discountCents: 200,
			subtotalCents: 2000,
			minPurchaseCents: 2000,
			reason: "",
		});
		expect(await quoteDiscount("welcome10", lines, "a@b.lt")).toEqual({
			discountCents: 200,
			subtotalCents: 2000,
			minPurchaseCents: 2000,
			reason: "",
		});
		expect(orders.quoteDiscount).toHaveBeenCalledWith({
			code: "welcome10",
			lines,
			email: "a@b.lt",
		});
		orders.quoteDiscount.mockResolvedValue({
			discountCents: 0,
			subtotalCents: 2000,
			minPurchaseCents: 0,
			reason: "surprise",
		});
		expect(await quoteDiscount("X", lines)).toBeNull();
	});

	it("is null when the backend fails or the code is malformed", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		orders.quoteDiscount.mockRejectedValue(new Error("down"));
		expect(await quoteDiscount("WELCOME10", lines)).toBeNull();
		expect(await quoteDiscount("x'; --", lines)).toBeNull();
	});

	it("re-quotes the cookie's code against the cart's available lines", async () => {
		orders.quoteDiscount.mockResolvedValue({
			discountCents: 0,
			subtotalCents: 1999,
			minPurchaseCents: 2000,
			reason: "min_purchase",
		});
		const cart = pricedCart([
			pricedLine({ qty: 2 }),
			pricedLine({ slug: "gone", available: false }),
		]);
		expect(await cartDiscount(cart)).toBeNull();
		cookie = "WELCOME10";
		expect(await cartDiscount(cart, "a@b.lt")).toEqual({
			code: "WELCOME10",
			quote: expect.objectContaining({ reason: "min_purchase" }),
		});
		expect(orders.quoteDiscount).toHaveBeenCalledWith({
			code: "WELCOME10",
			lines,
			email: "a@b.lt",
		});
	});
});
