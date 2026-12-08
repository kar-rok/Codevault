// @vitest-environment node
import Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";
import { refundKeyToCard } from "./key-refund";

const KEY = "k-abcdefabcdef";
const args = { paymentIntentId: "pi_123", keyId: KEY, amountCents: 1049 };

function fakeStripe(
	existing: { id: string; metadata: Record<string, string> }[],
) {
	const create = vi.fn(async () => ({ id: "re_new" }));
	const list = vi.fn(async () => ({ data: existing, has_more: false }));
	return {
		stripe: { refunds: { create, list } } as unknown as Stripe,
		create,
		list,
	};
}

describe("refundKeyToCard", () => {
	it("creates a refund for the key amount with metadata and idempotency key", async () => {
		const { stripe, create, list } = fakeStripe([
			{ id: "re_other", metadata: { key_id: "k-000000000000" } },
		]);
		expect(await refundKeyToCard(stripe, args)).toBe("re_new");
		expect(list).toHaveBeenCalledWith({ payment_intent: "pi_123", limit: 100 });
		expect(create).toHaveBeenCalledWith(
			{ payment_intent: "pi_123", amount: 1049, metadata: { key_id: KEY } },
			{ idempotencyKey: `return-${KEY}` },
		);
	});

	it("reuses an existing refund for the key", async () => {
		const { stripe, create } = fakeStripe([
			{ id: "re_1", metadata: { key_id: KEY } },
		]);
		expect(await refundKeyToCard(stripe, args)).toBe("re_1");
		expect(create).not.toHaveBeenCalled();
	});
});

// Request shapes against stripe-mock (docker compose up stripe-mock).
const STRIPE_MOCK = process.env.STRIPE_MOCK_URL ?? "http://localhost:12111";
const stripeMockUp = await fetch(STRIPE_MOCK).then(
	() => true,
	() => false,
);

describe.skipIf(!stripeMockUp)("refundKeyToCard (stripe-mock)", () => {
	it("lists and creates refunds Stripe accepts", async () => {
		const url = new URL(STRIPE_MOCK);
		const stripe = new Stripe("sk_test_keyrefund", {
			host: url.hostname,
			port: Number(url.port),
			protocol: "http",
			telemetry: false,
		});
		const id = await refundKeyToCard(stripe, args);
		expect(id).toMatch(/^re_/);
	});
});
