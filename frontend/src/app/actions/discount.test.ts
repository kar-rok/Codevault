// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { pricedCart, pricedLine } from "../../../test/cart-fixtures";

const { quoteDiscount, jar } = vi.hoisted(() => ({
	quoteDiscount: vi.fn(),
	jar: { set: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/lib/checkout/discount", async (real) => ({
	...(await real<typeof import("@/lib/checkout/discount")>()),
	quoteDiscount,
}));
vi.mock("@/lib/cart/current", () => ({
	currentCart: async () => pricedCart([pricedLine({ qty: 2 })]),
}));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));
vi.mock("next/headers", () => ({ cookies: async () => jar }));

const { applyDiscount, removeDiscount } = await import("./discount");

const form = (code: string) => {
	const f = new FormData();
	f.set("code", code);
	return f;
};

describe("discount actions", () => {
	beforeEach(() => vi.clearAllMocks());

	it("keeps an accepted code in the cookie", async () => {
		quoteDiscount.mockResolvedValue({
			discountCents: 200,
			subtotalCents: 2000,
			minPurchaseCents: 2000,
			reason: "",
		});
		expect(await applyDiscount(null, form(" welcome10 "))).toEqual({
			reason: "",
			minPurchaseCents: 2000,
		});
		expect(quoteDiscount).toHaveBeenCalledWith(
			"WELCOME10",
			[{ slug: "elden-ring", vendor: "PixelVault", qty: 2 }],
			"",
		);
		expect(jar.set).toHaveBeenCalledWith(
			"cv_discount",
			"WELCOME10",
			expect.objectContaining({ httpOnly: true, sameSite: "lax" }),
		);
	});

	it("returns the reason for a refused code and keeps no cookie", async () => {
		quoteDiscount.mockResolvedValue({
			discountCents: 0,
			subtotalCents: 1000,
			minPurchaseCents: 2000,
			reason: "min_purchase",
		});
		expect(await applyDiscount(null, form("WELCOME10"))).toEqual({
			reason: "min_purchase",
			minPurchaseCents: 2000,
		});
		quoteDiscount.mockResolvedValue(null);
		expect(await applyDiscount(null, form("WELCOME10"))).toEqual({
			reason: "failed",
			minPurchaseCents: 0,
		});
		expect(await applyDiscount(null, form("x'; --"))).toEqual({
			reason: "unknown",
			minPurchaseCents: 0,
		});
		expect(jar.set).not.toHaveBeenCalled();
	});

	it("removes the code", async () => {
		await removeDiscount();
		expect(jar.delete).toHaveBeenCalledWith("cv_discount");
	});
});
