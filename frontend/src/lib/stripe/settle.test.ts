// @vitest-environment node
import Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	CreditTopUpOutcome,
	SettleStripeOrderOutcome,
} from "@/gen/codevault/orders/v1/orders_service_pb";
import type { OrderView } from "@/lib/orders/backend";

// Real Stripe SDK calls go to stripe-mock (docker compose up stripe-mock).
const STRIPE_MOCK = process.env.STRIPE_MOCK_URL ?? "http://localhost:12111";
const stripeMockUp = await fetch(STRIPE_MOCK).then(
	() => true,
	() => false,
);
vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_settle");
vi.stubEnv("STRIPE_PUBLISHABLE_KEY", "pk_test_settle");
vi.stubEnv("STRIPE_API_BASE", STRIPE_MOCK);
vi.stubEnv("BETTER_AUTH_URL", "http://shop.test");

const ORDER = "o-abcdefabcdef";
const TOKEN = "e".repeat(43);
const orders = {
	settleStripeOrder: vi.fn(),
	claimPurchaseEmail: vi.fn(),
	creditTopUp: vi.fn(),
};
vi.mock("@/lib/grpc/client", () => ({ ordersClient: () => orders }));
const view = { id: ORDER, status: "fulfilled" } as OrderView;
const orderByToken = vi.fn(async () => view);
vi.mock("@/lib/orders/backend", () => ({ orderByToken }));
const sendPurchaseEmails = vi.fn();
vi.mock("@/lib/orders/email", () => ({ sendPurchaseEmails }));

const { settleStripe, creditStripeTopUp, settleTopUpReturn } = await import(
	"./settle"
);
const { stripeClient } = await import("./client");
const stripe = stripeClient();
if (!stripe) throw new Error("stripe client not configured");

const settled = (outcome: SettleStripeOrderOutcome) => ({
	outcome,
	orderId: ORDER,
});
// The email claim lets exactly one caller through, like the backend's.
function claimOnce() {
	let claimed = false;
	orders.claimPurchaseEmail.mockImplementation(async () => {
		if (claimed) return { already: true, token: "" };
		claimed = true;
		return { already: false, token: TOKEN };
	});
}

describe.skipIf(!stripeMockUp)("settleStripe (stripe-mock)", () => {
	beforeEach(() => {
		vi.restoreAllMocks();
		for (const fn of Object.values(orders)) fn.mockReset();
		sendPurchaseEmails.mockReset();
		claimOnce();
	});

	it("fulfilled: claims the email once and sends it with the email token", async () => {
		orders.settleStripeOrder.mockResolvedValue(
			settled(SettleStripeOrderOutcome.FULFILLED),
		);
		expect(await settleStripe("pi_settle1", "evt_1")).toBe("fulfilled");
		expect(orders.settleStripeOrder).toHaveBeenCalledWith({
			paymentIntentId: "pi_settle1",
			eventId: "evt_1",
		});
		expect(orders.claimPurchaseEmail).toHaveBeenCalledWith({ orderId: ORDER });
		expect(sendPurchaseEmails).toHaveBeenCalledExactlyOnceWith(
			view,
			TOKEN,
			"http://shop.test",
			"en",
		);
	});

	it("NEEDS_REFUND: exactly one refund, keyed by the payment intent", async () => {
		const refund = vi.spyOn(stripe.refunds, "create");
		orders.settleStripeOrder.mockResolvedValue(
			settled(SettleStripeOrderOutcome.NEEDS_REFUND),
		);
		expect(await settleStripe("pi_settle2", "evt_2")).toBe("refunded");
		expect(refund).toHaveBeenCalledExactlyOnceWith(
			{ payment_intent: "pi_settle2" },
			{ idempotencyKey: "refund-pi_settle2" },
		);
		expect(sendPurchaseEmails).not.toHaveBeenCalled();
	});

	it("NEEDS_REFUND on an intent refunded more than 24h ago still reads as refunded", async () => {
		// Stripe forgets idempotency keys after 24h; the repeat refund is then refused.
		vi.spyOn(stripe.refunds, "create").mockRejectedValue(
			new Stripe.errors.StripeInvalidRequestError({
				code: "charge_already_refunded",
				message: "Charge ch_1 has already been refunded.",
			}),
		);
		orders.settleStripeOrder.mockResolvedValue(
			settled(SettleStripeOrderOutcome.NEEDS_REFUND),
		);
		expect(await settleStripe("pi_settle2b", "evt_2b")).toBe("refunded");
	});

	it("the webhook and the complete page racing send one email", async () => {
		vi.spyOn(stripe.paymentIntents, "retrieve").mockResolvedValue({
			id: "pi_race",
			status: "succeeded",
		} as never);
		orders.settleStripeOrder
			.mockResolvedValueOnce(settled(SettleStripeOrderOutcome.FULFILLED))
			.mockResolvedValueOnce(
				settled(SettleStripeOrderOutcome.ALREADY_FULFILLED),
			);
		const results = await Promise.all([
			settleStripe("pi_race", "evt_race"),
			settleStripe("pi_race"),
		]);
		expect(results).toEqual(["fulfilled", "fulfilled"]);
		expect(orders.claimPurchaseEmail).toHaveBeenCalledTimes(2);
		expect(sendPurchaseEmails).toHaveBeenCalledTimes(1);
	});

	it("a duplicate event still sends emails a crashed first delivery missed", async () => {
		orders.settleStripeOrder.mockResolvedValue(
			settled(SettleStripeOrderOutcome.DUPLICATE_EVENT),
		);
		expect(await settleStripe("pi_dup", "evt_dup")).toBe("fulfilled");
		expect(sendPurchaseEmails).toHaveBeenCalledTimes(1);
	});

	it("the complete page reads the intent first: processing is pending, failed is failed", async () => {
		const retrieve = vi.spyOn(stripe.paymentIntents, "retrieve");
		retrieve.mockResolvedValueOnce({ status: "processing" } as never);
		expect(await settleStripe("pi_wait")).toBe("pending");
		retrieve.mockResolvedValueOnce({
			status: "requires_payment_method",
		} as never);
		expect(await settleStripe("pi_wait")).toBe("failed");
		expect(orders.settleStripeOrder).not.toHaveBeenCalled();
		// Against stripe-mock itself: a fresh intent is not paid yet.
		retrieve.mockRestore();
		expect(await settleStripe("pi_fresh")).toBe("failed");
	});

	it("backend errors propagate so the webhook answers 500", async () => {
		orders.settleStripeOrder.mockRejectedValue(new Error("backend down"));
		await expect(settleStripe("pi_err", "evt_err")).rejects.toThrow(
			"backend down",
		);
	});
});

describe.skipIf(!stripeMockUp)("creditStripeTopUp (stripe-mock)", () => {
	const intent = {
		id: "pi_top",
		amount: 1000,
		status: "succeeded",
		metadata: { kind: "top_up", user_id: "user-1" },
	} as never;

	beforeEach(() => {
		vi.restoreAllMocks();
		orders.creditTopUp.mockReset();
	});

	it("credits the amount to the metadata user", async () => {
		orders.creditTopUp.mockResolvedValue({
			outcome: CreditTopUpOutcome.CREDITED,
		});
		expect(await creditStripeTopUp(intent, "evt_top")).toBe("credited");
		expect(orders.creditTopUp).toHaveBeenCalledWith({
			userId: "user-1",
			cents: 1000,
			paymentIntentId: "pi_top",
			eventId: "evt_top",
		});
	});

	it("USER_GONE refunds once through Stripe", async () => {
		const refund = vi.spyOn(stripe.refunds, "create");
		orders.creditTopUp.mockResolvedValue({
			outcome: CreditTopUpOutcome.USER_GONE,
		});
		expect(await creditStripeTopUp(intent, "evt_gone")).toBe("refunded");
		expect(refund).toHaveBeenCalledExactlyOnceWith(
			{ payment_intent: "pi_top" },
			{ idempotencyKey: "refund-pi_top" },
		);
	});

	it("an intent that isn't a top-up is refused", async () => {
		await expect(
			creditStripeTopUp(
				{ ...(intent as object), metadata: { kind: "order" } } as never,
				"evt_x",
			),
		).rejects.toThrow();
		expect(orders.creditTopUp).not.toHaveBeenCalled();
	});
});

describe.skipIf(!stripeMockUp)("settleTopUpReturn (stripe-mock)", () => {
	const topUp = (over: object = {}) =>
		({
			id: "pi_back",
			amount: 2500,
			status: "succeeded",
			metadata: { kind: "top_up", user_id: "user-1" },
			...over,
		}) as never;

	beforeEach(() => {
		vi.restoreAllMocks();
		orders.creditTopUp.mockReset();
		orders.creditTopUp.mockResolvedValue({
			outcome: CreditTopUpOutcome.CREDITED,
		});
	});

	it("a succeeded top-up of the caller is credited without an event id", async () => {
		vi.spyOn(stripe.paymentIntents, "retrieve").mockResolvedValue(topUp());
		expect(await settleTopUpReturn("pi_back", "user-1")).toBe("credited");
		expect(orders.creditTopUp).toHaveBeenCalledWith({
			userId: "user-1",
			cents: 2500,
			paymentIntentId: "pi_back",
			eventId: "",
		});
	});

	it("processing is pending; another user's or an order intent is failed", async () => {
		const retrieve = vi.spyOn(stripe.paymentIntents, "retrieve");
		retrieve.mockResolvedValueOnce(topUp({ status: "processing" }));
		expect(await settleTopUpReturn("pi_back", "user-1")).toBe("pending");
		retrieve.mockResolvedValueOnce(topUp());
		expect(await settleTopUpReturn("pi_back", "user-2")).toBe("failed");
		retrieve.mockResolvedValueOnce(
			topUp({ metadata: { kind: "order", order_id: "o-abcdefabcdef" } }),
		);
		expect(await settleTopUpReturn("pi_back", "user-1")).toBe("failed");
		expect(orders.creditTopUp).not.toHaveBeenCalled();
	});
});
