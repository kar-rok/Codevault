import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PricedCart } from "@/lib/cart/price";
import { allOrders, getOrder } from "@/lib/orders/store";
import { pricedCart, pricedLine } from "../../../test/cart-fixtures";

let cart: PricedCart = pricedCart();
let session: { username: string; email: string } | null = null;
const jar = new Map<string, string>();
const clearCart = vi.fn();
vi.mock("@/lib/cart/current", () => ({ currentCart: async () => cart }));
vi.mock("@/lib/cart", () => ({ clearCart: () => clearCart() }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session }));
vi.mock("next/headers", () => ({
	cookies: async () => ({
		get: (n: string) => (jar.has(n) ? { value: jar.get(n) } : undefined),
		set: (n: string, v: string) => jar.set(n, v),
	}),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
	redirect: (to: string) => {
		throw new Error(`REDIRECT ${to}`);
	},
}));

const { payOrder, resolveProvider } = await import("./pay");
const { issueNonce } = await import("@/lib/orders/nonce");

const form = (fields: Record<string, string>) => {
	const f = new FormData();
	f.set("nonce", issueNonce());
	for (const [k, v] of Object.entries(fields)) f.set(k, v);
	return f;
};
const redirectOf = async (p: Promise<unknown>) =>
	((await p.catch((e: Error) => e)) as Error).message.replace("REDIRECT ", "");
const card = (n: string) =>
	form({
		lang: "en",
		method: "card",
		card: n,
		name: "A",
		exp: "12/30",
		cvc: "123",
	});

describe("payOrder", () => {
	beforeEach(() => {
		(globalThis as { __cvOrders?: unknown }).__cvOrders = undefined;
		cart = pricedCart([pricedLine({ qty: 2, lineCents: 2000 })]);
		session = null;
		jar.clear();
		clearCart.mockReset();
	});

	it("4242 → fulfilled, cart cleared, complete page", async () => {
		const to = await redirectOf(payOrder(card("4242 4242 4242 4242")));
		const [order] = allOrders();
		expect(to).toBe(`/en/checkout/complete/${order.id}`);
		expect(order).toMatchObject({
			status: "fulfilled",
			owner: null,
			subtotalCents: 2000,
			feeCents: 110,
			totalCents: 2110,
			method: "card",
		});
		expect(jar.get("cv_last_order")).toBe(order.id);
		expect(clearCart).toHaveBeenCalled();
		expect(JSON.stringify(order)).not.toContain("4242");
	});

	it("0002 → incomplete, error=card, cart kept", async () => {
		expect(await redirectOf(payOrder(card("4000 0000 0000 0002")))).toBe(
			"/en/checkout/payment?error=card",
		);
		expect(allOrders()[0].status).toBe("incomplete");
		expect(clearCart).not.toHaveBeenCalled();
	});

	it("paypal → provider page; logged-in owner recorded", async () => {
		session = { username: "u", email: "u@x" };
		const to = await redirectOf(
			payOrder(form({ lang: "en", method: "paypal" })),
		);
		const [order] = allOrders();
		expect(to).toBe(`/en/checkout/provider?order=${order.id}`);
		expect(order).toMatchObject({ status: "incomplete", owner: "u" });
	});

	it("empty or unavailable cart → back to cart, no order", async () => {
		cart = pricedCart();
		expect(await redirectOf(payOrder(card("4242424242424242")))).toBe(
			"/en/checkout",
		);
		cart = pricedCart([pricedLine({ available: false, lineCents: 0 })]);
		expect(await redirectOf(payOrder(card("4242424242424242")))).toBe(
			"/en/checkout",
		);
		expect(allOrders()).toHaveLength(0);
	});

	it("rejects wallet, unknown methods and incomplete card forms", async () => {
		for (const f of [
			form({ lang: "en", method: "wallet" }),
			form({ lang: "en", method: "bogus" }),
			form({ lang: "en", method: "card", card: "4242424242424242" }),
		]) {
			expect(await redirectOf(payOrder(f))).toBe("/en/checkout/payment");
		}
		expect(allOrders()).toHaveLength(0);
	});
});

describe("resolveProvider", () => {
	beforeEach(() => {
		(globalThis as { __cvOrders?: unknown }).__cvOrders = undefined;
		cart = pricedCart([pricedLine()]);
		session = null;
		jar.clear();
		clearCart.mockReset();
	});

	const start = async () => {
		await redirectOf(payOrder(form({ lang: "en", method: "paypal" })));
		return allOrders()[0].id;
	};

	it("approve → fulfilled, cart cleared", async () => {
		const id = await start();
		expect(
			await redirectOf(
				resolveProvider(form({ lang: "en", order: id, decision: "approve" })),
			),
		).toBe(`/en/checkout/complete/${id}`);
		expect(getOrder(id)?.status).toBe("fulfilled");
		expect(clearCart).toHaveBeenCalled();
	});

	it("decline → error=declined", async () => {
		const id = await start();
		expect(
			await redirectOf(
				resolveProvider(form({ lang: "en", order: id, decision: "decline" })),
			),
		).toBe("/en/checkout/payment?error=declined");
		expect(getOrder(id)?.status).toBe("incomplete");
	});

	it("someone else's order → cart", async () => {
		const id = await start();
		jar.clear();
		expect(
			await redirectOf(
				resolveProvider(form({ lang: "en", order: id, decision: "approve" })),
			),
		).toBe("/en/checkout");
		expect(getOrder(id)?.status).toBe("incomplete");
	});
});

describe("review fixes", () => {
	beforeEach(() => {
		(globalThis as { __cvOrders?: unknown }).__cvOrders = undefined;
		cart = pricedCart([pricedLine()]);
		session = null;
		jar.clear();
		clearCart.mockReset();
	});

	it("double submit with one nonce creates one order", async () => {
		const f = card("4242424242424242");
		await redirectOf(payOrder(f));
		expect(await redirectOf(payOrder(f))).toBe("/en/checkout");
		expect(allOrders()).toHaveLength(1);
	});

	it("missing nonce is refused", async () => {
		const f = card("4242424242424242");
		f.delete("nonce");
		expect(await redirectOf(payOrder(f))).toBe("/en/checkout");
		expect(allOrders()).toHaveLength(0);
	});

	it("a stale provider order can't be approved after a newer attempt", async () => {
		await redirectOf(payOrder(form({ lang: "en", method: "paypal" })));
		const old = allOrders()[0].id;
		await redirectOf(payOrder(form({ lang: "en", method: "crypto" })));
		expect(
			await redirectOf(
				resolveProvider(form({ lang: "en", order: old, decision: "approve" })),
			),
		).toBe("/en/checkout");
		expect(getOrder(old)?.status).toBe("incomplete");
		expect(clearCart).not.toHaveBeenCalled();
	});
});
