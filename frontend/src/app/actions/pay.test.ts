// @vitest-environment node
import { Code, ConnectError } from "@connectrpc/connect";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PricedCart } from "@/lib/cart/price";
import type { OrderView } from "@/lib/orders/backend";
import { pricedCart, pricedLine } from "../../../test/cart-fixtures";

const ID = "o-abcdefabcdef";
const OLD = "o-oldoldoldold";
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
	attachPaymentIntent: vi.fn(),
	payWithWallet: vi.fn(),
};
const sendPurchaseEmailsOnce = vi.fn();
const stripe = {
	paymentIntents: { create: vi.fn(), cancel: vi.fn() },
};
let stripeConfigured = false;
vi.mock("@/lib/cart/current", () => ({ currentCart: async () => cart }));
vi.mock("@/lib/cart", () => ({ clearCart: () => clearCart() }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session }));
vi.mock("@/lib/orders/backend", () => ({
	HOLD_COOKIE: "cv_hold",
	LAST_ORDER_COOKIE: "cv_last_order",
	LAST_TOKEN_COOKIE: "cv_last_token",
	...backend,
}));
vi.mock("@/lib/orders/claim-email", () => ({ sendPurchaseEmailsOnce }));
vi.mock("@/lib/stripe/client", () => ({
	stripeClient: () => (stripeConfigured ? stripe : null),
}));
vi.mock("next/headers", () => ({
	cookies: async () => ({
		get: (n: string) => (jar.has(n) ? { value: jar.get(n) } : undefined),
		set: (n: string, v: string) => jar.set(n, v),
		delete: (n: string) => jar.delete(n),
	}),
	headers: async () => new Headers({ origin: "http://shop.test" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
	redirect: (to: string) => {
		throw new Error(`REDIRECT ${to}`);
	},
}));

const {
	payOrder,
	resolveProvider,
	startStripePayment,
	payWithWallet,
	finishCheckout,
} = await import("./pay");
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
		method: "stripe",
		card: n,
		name: "A",
		exp: "12/30",
		cvc: "123",
		email: "g@example.com",
		...extra,
	});
const view = (
	status: OrderView["status"],
	over: Partial<OrderView> = {},
): OrderView => ({
	id: ID,
	status,
	method: "bank-seb",
	email: "g@example.com",
	subtotalCents: 1000,
	discountCents: 0,
	discountCode: "",
	feeCents: 49,
	totalCents: 1049,
	createdAt: "2026-12-02T10:00:00.000Z",
	paidAt: null,
	declineReason: null,
	paymentIntentId: "",
	items: [],
	keys: [],
	...over,
});

beforeEach(() => {
	cart = pricedCart([pricedLine({ qty: 2, lineCents: 2000 })]);
	session = null;
	stripeConfigured = false;
	jar.clear();
	clearCart.mockReset();
	sendPurchaseEmailsOnce.mockReset();
	for (const fn of Object.values(backend)) fn.mockReset();
	stripe.paymentIntents.create.mockReset();
	stripe.paymentIntents.cancel.mockReset();
	backend.createOrder.mockResolvedValue({ orderId: ID, token: TOKEN });
	backend.orderByToken.mockResolvedValue(view("fulfilled"));
});

describe("payOrder (mock card without Stripe keys, mock banks)", () => {
	it("4242 → settled, cart cleared, emails once, complete page", async () => {
		const to = await redirectOf(payOrder(card("4242 4242 4242 4242")));
		expect(to).toBe(`/en/checkout/complete/${ID}`);
		expect(backend.createOrder).toHaveBeenCalledWith({
			method: "stripe",
			email: "g@example.com",
		});
		expect(backend.settleOrder).toHaveBeenCalledWith(ID, true, false);
		expect(jar.get("cv_last_order")).toBe(ID);
		expect(clearCart).toHaveBeenCalled();
		expect(sendPurchaseEmailsOnce).toHaveBeenCalledWith(
			ID,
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
		expect(sendPurchaseEmailsOnce).not.toHaveBeenCalled();
	});

	it("the mock card is refused once Stripe is configured", async () => {
		stripeConfigured = true;
		expect(await redirectOf(payOrder(card("4242424242424242")))).toBe(
			"/en/checkout/payment",
		);
		expect(backend.createOrder).not.toHaveBeenCalled();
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

	it("mock bank → provider page; accounts pay with their own email", async () => {
		session = { id: "user-u", email: "u@example.com", name: "u" };
		const to = await redirectOf(
			payOrder(form({ lang: "en", method: "bank-seb", email: "x@y.z" })),
		);
		expect(to).toBe(`/en/checkout/provider?order=${ID}`);
		expect(backend.createOrder).toHaveBeenCalledWith({
			method: "bank-seb",
			email: "u@example.com",
		});
		expect(backend.settleOrder).not.toHaveBeenCalled();
	});

	it("a demo visitor (shown as test@codevault) can pay by bank", async () => {
		session = { id: "user-d", email: "test@codevault", name: "Test user" };
		const to = await redirectOf(
			payOrder(form({ lang: "en", method: "bank-seb" })),
		);
		expect(to).toBe(`/en/checkout/provider?order=${ID}`);
		expect(backend.createOrder).toHaveBeenCalledWith({
			method: "bank-seb",
			email: "test@codevault",
		});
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

	it("rejects wallet, removed or unknown methods, incomplete cards and bad guest email", async () => {
		for (const f of [
			form({ lang: "en", method: "wallet", email: "g@example.com" }),
			form({ lang: "en", method: "crypto", email: "g@example.com" }),
			form({ lang: "en", method: "paypal", email: "g@example.com" }),
			form({ lang: "en", method: "bogus", email: "g@example.com" }),
			form({ lang: "en", method: "stripe", card: "4242424242424242" }),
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

	it("approve → settled, cart cleared, emails once", async () => {
		expect(await decide("approve")).toBe(`/en/checkout/complete/${ID}`);
		expect(backend.settleOrder).toHaveBeenCalledWith(ID, true, false);
		expect(clearCart).toHaveBeenCalled();
		expect(sendPurchaseEmailsOnce).toHaveBeenCalledWith(
			ID,
			"http://shop.test",
			"en",
		);
	});

	it("decline → settle without keeping the hold, error=declined", async () => {
		expect(await decide("decline")).toBe("/en/checkout/payment?error=declined");
		expect(backend.settleOrder).toHaveBeenCalledWith(ID, false, false);
		expect(clearCart).not.toHaveBeenCalled();
	});

	it("an order this browser can't see, a stale one, or not a bank order → cart", async () => {
		backend.viewableOrder.mockResolvedValue(null);
		expect(await decide("approve")).toBe("/en/checkout");
		backend.viewableOrder.mockResolvedValue(view("incomplete", { id: OLD }));
		expect(await decide("approve", OLD)).toBe("/en/checkout");
		backend.viewableOrder.mockResolvedValue(view("fulfilled"));
		expect(await decide("approve")).toBe("/en/checkout");
		for (const method of ["stripe", "wallet"]) {
			backend.viewableOrder.mockResolvedValue(view("incomplete", { method }));
			expect(await decide("approve")).toBe("/en/checkout");
		}
		expect(backend.settleOrder).not.toHaveBeenCalled();
	});
});

describe("startStripePayment", () => {
	const start = (extra: Record<string, string> = {}) =>
		startStripePayment(form({ lang: "en", email: "g@example.com", ...extra }));

	beforeEach(() => {
		stripeConfigured = true;
		backend.orderByToken.mockResolvedValue(
			view("incomplete", {
				method: "stripe",
				feeCents: 110,
				subtotalCents: 2000,
				totalCents: 2110,
			}),
		);
		stripe.paymentIntents.create.mockResolvedValue({
			id: "pi_new",
			client_secret: "pi_new_secret_x",
		});
	});

	it("creates an order and an intent for the backend total, keyed by the order", async () => {
		expect(await start()).toEqual({
			ok: true,
			clientSecret: "pi_new_secret_x",
			orderId: ID,
		});
		expect(backend.createOrder).toHaveBeenCalledWith({
			method: "stripe",
			email: "g@example.com",
		});
		expect(stripe.paymentIntents.create).toHaveBeenCalledExactlyOnceWith(
			{
				amount: 2110,
				currency: "eur",
				automatic_payment_methods: { enabled: true },
				metadata: { kind: "order", order_id: ID },
			},
			{ idempotencyKey: `pi-${ID}` },
		);
		expect(backend.attachPaymentIntent).toHaveBeenCalledWith(ID, "pi_new");
		expect(jar.get("cv_last_order")).toBe(ID);
		expect(jar.get("cv_last_token")).toBe(TOKEN);
	});

	it("consumes the nonce once", async () => {
		const f = form({ lang: "en", email: "g@example.com" });
		expect(await startStripePayment(f)).toMatchObject({ ok: true });
		expect(await startStripePayment(f)).toEqual({
			ok: false,
			error: "expired",
		});
		expect(backend.createOrder).toHaveBeenCalledTimes(1);
		expect(stripe.paymentIntents.create).toHaveBeenCalledTimes(1);
	});

	it("a second start for the same cart cancels the previous intent", async () => {
		jar.set("cv_last_order", OLD);
		backend.viewableOrder.mockResolvedValue(
			view("incomplete", {
				id: OLD,
				method: "stripe",
				paymentIntentId: "pi_old",
			}),
		);
		stripe.paymentIntents.cancel.mockRejectedValue(new Error("already final"));
		expect(await start()).toMatchObject({ ok: true, orderId: ID });
		expect(stripe.paymentIntents.cancel).toHaveBeenCalledExactlyOnceWith(
			"pi_old",
		);
		expect(stripe.paymentIntents.create).toHaveBeenCalledTimes(1);
	});

	it("refuses a bad guest email, an empty cart and missing Stripe before any intent", async () => {
		expect(await start({ email: "nope" })).toEqual({
			ok: false,
			error: "email",
		});
		cart = pricedCart();
		expect(await start()).toEqual({ ok: false, error: "cart" });
		stripeConfigured = false;
		cart = pricedCart([pricedLine()]);
		expect(await start()).toEqual({ ok: false, error: "failed" });
		expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
	});

	it("a shortfall or a backend error never reaches Stripe", async () => {
		backend.createOrder.mockResolvedValueOnce({
			short: [{ slug: "elden-ring", vendor: "PixelVault", available: 0 }],
		});
		expect(await start()).toEqual({ ok: false, error: "stock" });
		backend.createOrder.mockRejectedValueOnce(new Error("down"));
		vi.spyOn(console, "error").mockImplementation(() => {});
		expect(await start()).toEqual({ ok: false, error: "failed" });
		expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
	});
});

describe("payWithWallet", () => {
	const pay = () => redirectOf(payWithWallet(form({ lang: "en" })));

	beforeEach(() => {
		session = { id: "user-u", email: "u@example.com", name: "u" };
		backend.payWithWallet.mockResolvedValue("ok");
	});

	it("signed out → login", async () => {
		session = null;
		expect(await pay()).toBe(
			`/en/login?next=${encodeURIComponent("/en/checkout/payment")}`,
		);
		expect(backend.createOrder).not.toHaveBeenCalled();
	});

	it("pays from the balance: cart cleared, emails once, complete page", async () => {
		expect(await pay()).toBe(`/en/checkout/complete/${ID}`);
		expect(backend.createOrder).toHaveBeenCalledWith({
			method: "wallet",
			email: "u@example.com",
		});
		expect(backend.payWithWallet).toHaveBeenCalledWith(ID);
		expect(clearCart).toHaveBeenCalled();
		expect(sendPurchaseEmailsOnce).toHaveBeenCalledWith(
			ID,
			"http://shop.test",
			"en",
		);
	});

	it("not enough balance → error=balance, cart kept", async () => {
		backend.payWithWallet.mockResolvedValue("insufficient");
		expect(await pay()).toBe("/en/checkout/payment?error=balance");
		expect(clearCart).not.toHaveBeenCalled();
		expect(sendPurchaseEmailsOnce).not.toHaveBeenCalled();
	});

	it("lost stock → error=stock", async () => {
		backend.payWithWallet.mockResolvedValue("conflict");
		expect(await pay()).toBe("/en/checkout/payment?error=stock");
	});
});

describe("finishCheckout", () => {
	it("clears the cart once, only for the browser's own just-paid order", async () => {
		jar.set("cv_last_order", ID);
		jar.set("cv_hold", "h-aaaaaaaaaaaa");
		jar.set("cv_discount", "WELCOME10");
		await finishCheckout(OLD);
		expect(clearCart).not.toHaveBeenCalled();
		await finishCheckout(ID);
		expect(clearCart).not.toHaveBeenCalled();
		jar.set("cv_last_token", TOKEN);
		await finishCheckout(ID);
		expect(clearCart).toHaveBeenCalledTimes(1);
		expect(jar.has("cv_hold")).toBe(false);
		expect(jar.has("cv_last_token")).toBe(false);
		// The code was spent on this order.
		expect(jar.has("cv_discount")).toBe(false);
		await finishCheckout(ID);
		expect(clearCart).toHaveBeenCalledTimes(1);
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
		vi.spyOn(console, "error").mockImplementation(() => {});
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

describe("discount code refused by the backend", () => {
	beforeEach(() => {
		backend.createOrder.mockResolvedValue({ discountRefused: "min_purchase" });
	});

	it("payOrder sends the discount code and shows a refusal without charging", async () => {
		expect(await redirectOf(payOrder(card("4242 4242 4242 4242")))).toBe(
			"/en/checkout/payment?error=discount",
		);
		expect(backend.settleOrder).not.toHaveBeenCalled();
		expect(clearCart).not.toHaveBeenCalled();

		stripeConfigured = true;
		expect(
			await startStripePayment(form({ lang: "en", email: "g@example.com" })),
		).toEqual({ ok: false, error: "discount" });
		expect(stripe.paymentIntents.create).not.toHaveBeenCalled();

		session = { id: "user-u", email: "u@example.com", name: "u" };
		expect(await redirectOf(payWithWallet(form({ lang: "en" })))).toBe(
			"/en/checkout/payment?error=discount",
		);
		expect(backend.payWithWallet).not.toHaveBeenCalled();
	});

	it("a code used meanwhile by the same email declines the wallet payment", async () => {
		session = { id: "user-u", email: "u@example.com", name: "u" };
		backend.createOrder.mockResolvedValue({ orderId: ID, token: TOKEN });
		backend.payWithWallet.mockResolvedValue("discount");
		expect(await redirectOf(payWithWallet(form({ lang: "en" })))).toBe(
			"/en/checkout/payment?error=discount",
		);
		expect(clearCart).not.toHaveBeenCalled();
	});
});
