// @vitest-environment node
import { Code, ConnectError } from "@connectrpc/connect";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PricedCart } from "@/lib/cart/price";
import type { OrderView } from "@/lib/orders/backend";
import { pricedCart, pricedLine } from "../../../test/cart-fixtures";

const ID = "o-abcdefabcdef";
const TOKEN = "t".repeat(43);
let cart: PricedCart = pricedCart();
let session: { id: string; email: string; name: string } | null = null;
const jar = new Map<string, string>();
const clearCart = vi.fn();
const backend = {
	createOrder: vi.fn(),
	settleOrder: vi.fn(),
	viewableOrder: vi.fn(),
	orderByToken: vi.fn(),
};
const sendPurchaseEmails = vi.fn();
vi.mock("@/lib/cart/current", () => ({ currentCart: async () => cart }));
vi.mock("@/lib/cart", () => ({ clearCart: () => clearCart() }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session }));
vi.mock("@/lib/orders/backend", () => ({
	HOLD_COOKIE: "cv_hold",
	LAST_ORDER_COOKIE: "cv_last_order",
	LAST_TOKEN_COOKIE: "cv_last_token",
	...backend,
}));
vi.mock("@/lib/orders/email", () => ({ sendPurchaseEmails }));
vi.mock("next/headers", () => ({
	cookies: async () => ({
		get: (n: string) => (jar.has(n) ? { value: jar.get(n) } : undefined),
		set: (n: string, v: string) => jar.set(n, v),
		delete: (n: string) => jar.delete(n),
	}),
	headers: async () => new Headers({ origin: "http://shop.test" }),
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
const card = (n: string, extra: Record<string, string> = {}) =>
	form({
		lang: "en",
		method: "card",
		card: n,
		name: "A",
		exp: "12/30",
		cvc: "123",
		email: "g@example.com",
		...extra,
	});
const view = (status: OrderView["status"]): OrderView => ({
	id: ID,
	status,
	method: "paypal",
	email: "g@example.com",
	subtotalCents: 1000,
	feeCents: 85,
	totalCents: 1085,
	createdAt: "2026-12-02T10:00:00.000Z",
	items: [],
	keys: [],
});

beforeEach(() => {
	cart = pricedCart([pricedLine({ qty: 2, lineCents: 2000 })]);
	session = null;
	jar.clear();
	clearCart.mockReset();
	sendPurchaseEmails.mockReset();
	for (const fn of Object.values(backend)) fn.mockReset();
	backend.createOrder.mockResolvedValue({ orderId: ID, token: TOKEN });
	backend.orderByToken.mockResolvedValue(view("fulfilled"));
});

describe("payOrder", () => {
	it("4242 → settled, cart cleared, emails, complete page", async () => {
		const to = await redirectOf(payOrder(card("4242 4242 4242 4242")));
		expect(to).toBe(`/en/checkout/complete/${ID}`);
		expect(backend.createOrder).toHaveBeenCalledWith({
			method: "card",
			email: "g@example.com",
		});
		expect(backend.settleOrder).toHaveBeenCalledWith(ID, true, false);
		expect(jar.get("cv_last_order")).toBe(ID);
		expect(clearCart).toHaveBeenCalled();
		expect(sendPurchaseEmails).toHaveBeenCalledWith(
			view("fulfilled"),
			TOKEN,
			"http://shop.test",
			"en",
		);
	});

	it("card decline → settle(id,false,true), error=card, cart kept", async () => {
		expect(await redirectOf(payOrder(card("4000 0000 0000 0002")))).toBe(
			"/en/checkout/payment?error=card",
		);
		expect(backend.settleOrder).toHaveBeenCalledWith(ID, false, true);
		expect(clearCart).not.toHaveBeenCalled();
		expect(sendPurchaseEmails).not.toHaveBeenCalled();
	});

	it("shortfall → error=stock, nothing settled", async () => {
		backend.createOrder.mockResolvedValue({
			short: [{ slug: "elden-ring", vendor: "PixelVault", available: 1 }],
		});
		expect(await redirectOf(payOrder(card("4242424242424242")))).toBe(
			"/en/checkout/payment?error=stock",
		);
		expect(backend.settleOrder).not.toHaveBeenCalled();
	});

	it("paypal → provider page; accounts pay with their own email", async () => {
		session = { id: "user-u", email: "u@example.com", name: "u" };
		const to = await redirectOf(
			payOrder(form({ lang: "en", method: "paypal", email: "x@y.z" })),
		);
		expect(to).toBe(`/en/checkout/provider?order=${ID}`);
		expect(backend.createOrder).toHaveBeenCalledWith({
			method: "paypal",
			email: "u@example.com",
		});
		expect(backend.settleOrder).not.toHaveBeenCalled();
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
		expect(backend.createOrder).not.toHaveBeenCalled();
	});

	it("rejects wallet, unknown methods, incomplete cards and bad guest email", async () => {
		for (const f of [
			form({ lang: "en", method: "wallet", email: "g@example.com" }),
			form({ lang: "en", method: "bogus", email: "g@example.com" }),
			form({ lang: "en", method: "card", card: "4242424242424242" }),
			card("4242424242424242", { email: "" }),
			card("4242424242424242", { email: "not-an-email" }),
		]) {
			expect(await redirectOf(payOrder(f))).toBe("/en/checkout/payment");
		}
		expect(backend.createOrder).not.toHaveBeenCalled();
	});
});

describe("resolveProvider", () => {
	const decide = (decision: string, order = ID) =>
		redirectOf(resolveProvider(form({ lang: "en", order, decision })));

	beforeEach(() => {
		jar.set("cv_last_order", ID);
		jar.set("cv_last_token", TOKEN);
		backend.viewableOrder.mockResolvedValue(view("incomplete"));
	});

	it("approve → settled, cart cleared, emails", async () => {
		expect(await decide("approve")).toBe(`/en/checkout/complete/${ID}`);
		expect(backend.settleOrder).toHaveBeenCalledWith(ID, true, false);
		expect(clearCart).toHaveBeenCalled();
		expect(sendPurchaseEmails).toHaveBeenCalled();
	});

	it("decline → settle without keeping the hold, error=declined", async () => {
		expect(await decide("decline")).toBe("/en/checkout/payment?error=declined");
		expect(backend.settleOrder).toHaveBeenCalledWith(ID, false, false);
		expect(clearCart).not.toHaveBeenCalled();
	});

	it("an order this browser can't see, or a stale one → cart", async () => {
		backend.viewableOrder.mockResolvedValue(null);
		expect(await decide("approve")).toBe("/en/checkout");
		backend.viewableOrder.mockResolvedValue({
			...view("incomplete"),
			id: "o-oldoldoldold",
		});
		expect(await decide("approve", "o-oldoldoldold")).toBe("/en/checkout");
		backend.viewableOrder.mockResolvedValue(view("fulfilled"));
		expect(await decide("approve")).toBe("/en/checkout");
		expect(backend.settleOrder).not.toHaveBeenCalled();
	});
});

describe("double submit and settle errors", () => {
	const conflict = () => new ConnectError("conflict", Code.FailedPrecondition);

	it("the same nonce twice creates one order", async () => {
		const f = card("4242424242424242");
		await redirectOf(payOrder(f));
		expect(await redirectOf(payOrder(f))).toBe("/en/checkout");
		expect(backend.createOrder).toHaveBeenCalledTimes(1);
	});

	it("missing nonce is refused", async () => {
		const f = card("4242424242424242");
		f.delete("nonce");
		expect(await redirectOf(payOrder(f))).toBe("/en/checkout");
		expect(backend.createOrder).not.toHaveBeenCalled();
	});

	it("approve conflict on an already fulfilled order → complete page", async () => {
		backend.settleOrder.mockRejectedValue(conflict());
		backend.viewableOrder.mockResolvedValue(view("fulfilled"));
		expect(await redirectOf(payOrder(card("4242424242424242")))).toBe(
			`/en/checkout/complete/${ID}`,
		);
	});

	it("approve conflict otherwise → error=stock", async () => {
		backend.settleOrder.mockRejectedValue(conflict());
		backend.viewableOrder.mockResolvedValue(view("incomplete"));
		expect(await redirectOf(payOrder(card("4242424242424242")))).toBe(
			"/en/checkout/payment?error=stock",
		);
		expect(clearCart).not.toHaveBeenCalled();
	});

	it("any other settle error → error=failed", async () => {
		backend.settleOrder.mockRejectedValue(new Error("down"));
		expect(await redirectOf(payOrder(card("4242424242424242")))).toBe(
			"/en/checkout/payment?error=failed",
		);
		expect(await redirectOf(payOrder(card("4000000000000002")))).toBe(
			"/en/checkout/payment?error=failed",
		);
	});

	it("a repeated provider click redirects instead of throwing", async () => {
		jar.set("cv_last_order", ID);
		backend.viewableOrder.mockResolvedValue(view("incomplete"));
		backend.settleOrder.mockRejectedValue(conflict());
		const decide = (decision: string) =>
			redirectOf(resolveProvider(form({ lang: "en", order: ID, decision })));
		expect(await decide("decline")).toBe("/en/checkout/payment?error=declined");
		expect(await decide("approve")).toBe("/en/checkout/payment?error=stock");
	});
});
