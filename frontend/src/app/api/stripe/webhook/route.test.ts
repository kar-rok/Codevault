// @vitest-environment node
import Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Test-only signing secret: never a real one.
const SECRET = "whsec_test_only_webhook_secret";
vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_webhook");
vi.stubEnv("STRIPE_PUBLISHABLE_KEY", "pk_test_webhook");
vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);

const settleStripe = vi.fn();
const creditStripeTopUp = vi.fn();
vi.mock("@/lib/stripe/settle", () => ({ settleStripe, creditStripeTopUp }));

const { POST } = await import("./route");
const signer = new Stripe("sk_test_signer").webhooks;

const event = (
	type: string,
	metadata: Record<string, string> = { order_id: "o-abcdefabcdef" },
) =>
	JSON.stringify({
		id: "evt_test1",
		object: "event",
		type,
		data: { object: { id: "pi_test1", object: "payment_intent", metadata } },
	});

async function deliver(
	payload: string,
	opts: { secret?: string; timestamp?: number } = {},
) {
	const signature = await signer.generateTestHeaderStringAsync({
		payload,
		secret: opts.secret ?? SECRET,
		timestamp: opts.timestamp,
	});
	return POST(
		new Request("http://shop.test/api/stripe/webhook", {
			method: "POST",
			headers: { "stripe-signature": signature },
			body: payload,
		}),
	);
}

describe("stripe webhook", () => {
	beforeEach(() => {
		settleStripe.mockReset().mockResolvedValue("fulfilled");
		creditStripeTopUp.mockReset().mockResolvedValue("credited");
	});

	it("rejects a payload signed with another secret", async () => {
		const res = await deliver(event("payment_intent.succeeded"), {
			secret: "whsec_someone_else",
		});
		expect(res.status).toBe(400);
		expect(settleStripe).not.toHaveBeenCalled();
	});

	it("rejects a replayed delivery older than the tolerance", async () => {
		const old = Math.floor(Date.now() / 1000) - 3600;
		const res = await deliver(event("payment_intent.succeeded"), {
			timestamp: old,
		});
		expect(res.status).toBe(400);
		expect(settleStripe).not.toHaveBeenCalled();
	});

	it("rejects a missing signature", async () => {
		const res = await POST(
			new Request("http://shop.test/api/stripe/webhook", {
				method: "POST",
				body: event("payment_intent.succeeded"),
			}),
		);
		expect(res.status).toBe(400);
		expect(settleStripe).not.toHaveBeenCalled();
	});

	it("settles a succeeded order payment once, with the event id", async () => {
		const res = await deliver(event("payment_intent.succeeded"));
		expect(res.status).toBe(200);
		expect(settleStripe).toHaveBeenCalledExactlyOnceWith(
			"pi_test1",
			"evt_test1",
		);
		expect(creditStripeTopUp).not.toHaveBeenCalled();
	});

	it("a failed payment changes nothing (Stripe may still retry it)", async () => {
		const res = await deliver(event("payment_intent.payment_failed"));
		expect(res.status).toBe(200);
		expect(settleStripe).not.toHaveBeenCalled();
		expect(creditStripeTopUp).not.toHaveBeenCalled();
	});

	it("routes top-ups to the wallet credit", async () => {
		const res = await deliver(
			event("payment_intent.succeeded", { kind: "top_up", user_id: "u-1" }),
		);
		expect(res.status).toBe(200);
		expect(creditStripeTopUp).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ id: "pi_test1" }),
			"evt_test1",
		);
		expect(settleStripe).not.toHaveBeenCalled();
	});

	it("a backend error answers 500 so Stripe retries", async () => {
		settleStripe.mockRejectedValue(new Error("backend down"));
		vi.spyOn(console, "error").mockImplementation(() => {});
		const res = await deliver(event("payment_intent.succeeded"));
		expect(res.status).toBe(500);
	});
});
