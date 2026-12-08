// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORDER = "o-abcdefabcdef";
const TOKEN = "t".repeat(43);
const backend = {
	revealKey: vi.fn(),
	returnKey: vi.fn(),
	recordKeyRefund: vi.fn(),
	viewableOrder: vi.fn(),
	orderByToken: vi.fn(),
	keyOwner: vi.fn(),
};
vi.mock("@/lib/orders/backend", () => backend);
// A fake Stripe (stripe-mock is stateless, so it can't hold earlier refunds).
const refunds = { list: vi.fn(), create: vi.fn() };
let stripeConfigured = true;
vi.mock("@/lib/stripe/client", () => ({
	stripeClient: () => (stripeConfigured ? { refunds } : null),
}));

const { revealKey, returnKey } = await import("./keys");
const key = { id: "k1", state: "revealed", code: "X" };
const KEY = "k-abcdefabcdef";
const cardKey = (owed: boolean) => ({
	id: KEY,
	state: "refunded",
	code: "",
	unitCents: 1049,
	refundCents: 1049,
	refundTo: "card",
	refundOwed: owed,
});
const owedReturn = {
	key: cardKey(true),
	stripeRefundCents: 1049,
	paymentIntentId: "pi_guest",
};

describe("key actions", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		stripeConfigured = true;
		refunds.list.mockResolvedValue({ data: [], has_more: false });
		refunds.create.mockResolvedValue({ id: "re_new" });
		backend.keyOwner.mockImplementation(async (token: string) => ({
			orderId: ORDER,
			token,
		}));
	});

	it("builds the owner on the server, passing only the url token", async () => {
		backend.revealKey.mockResolvedValue(key);
		const res = await revealKey("k1", {
			token: TOKEN,
			orderId: "o-000000000000",
		} as never);
		expect(res).toEqual(key);
		expect(backend.revealKey).toHaveBeenCalledWith("k1", {
			orderId: ORDER,
			token: TOKEN,
		});
	});

	it("conflict refetches the key's current state", async () => {
		backend.returnKey.mockResolvedValue({ error: "conflict" });
		backend.viewableOrder.mockResolvedValue({
			keys: [{ id: "k1", state: "refunded" }],
		});
		const res = await returnKey("k1", {});
		expect(res).toEqual({
			error: "conflict",
			key: { id: "k1", state: "refunded" },
		});
	});

	it("refunds the card and records it for a guest card key", async () => {
		backend.returnKey.mockResolvedValue(owedReturn);
		backend.recordKeyRefund.mockResolvedValue(cardKey(false));
		const res = await returnKey(KEY, { token: TOKEN });
		expect(refunds.create).toHaveBeenCalledWith(
			{ payment_intent: "pi_guest", amount: 1049, metadata: { key_id: KEY } },
			{ idempotencyKey: `return-${KEY}` },
		);
		expect(backend.recordKeyRefund).toHaveBeenCalledWith(
			KEY,
			{ orderId: ORDER, token: TOKEN },
			"re_new",
		);
		expect(res).toEqual(cardKey(false));
	});

	it("leaves the refund owed when Stripe is not configured", async () => {
		stripeConfigured = false;
		backend.returnKey.mockResolvedValue(owedReturn);
		expect(await returnKey(KEY, {})).toEqual({
			error: "refundPending",
			key: cardKey(true),
		});
		expect(backend.recordKeyRefund).not.toHaveBeenCalled();
	});

	it("leaves the refund owed when Stripe or the record call fails", async () => {
		backend.returnKey.mockResolvedValue(owedReturn);
		refunds.create.mockRejectedValueOnce(new Error("stripe down"));
		expect(await returnKey(KEY, {})).toEqual({
			error: "refundPending",
			key: cardKey(true),
		});
		backend.recordKeyRefund.mockResolvedValue({ error: "conflict" });
		expect(await returnKey(KEY, {})).toEqual({
			error: "refundPending",
			key: cardKey(true),
		});
	});

	it("does not call Stripe for wallet or mock-bank keys", async () => {
		for (const refundTo of ["wallet", "none"]) {
			const returned = { ...cardKey(false), refundTo };
			backend.returnKey.mockResolvedValue({
				key: returned,
				stripeRefundCents: 0,
				paymentIntentId: "",
			});
			expect(await returnKey(KEY, {})).toEqual(returned);
		}
		expect(refunds.list).not.toHaveBeenCalled();
		expect(refunds.create).not.toHaveBeenCalled();
		expect(backend.recordKeyRefund).not.toHaveBeenCalled();
	});

	it("retry records an earlier refund without creating another", async () => {
		// Stripe refunded, but recording it failed: the key is still owed.
		backend.returnKey.mockResolvedValue(owedReturn);
		refunds.list.mockResolvedValue({
			data: [{ id: "re_1", metadata: { key_id: KEY } }],
			has_more: false,
		});
		backend.recordKeyRefund.mockResolvedValue(cardKey(false));
		expect(await returnKey(KEY, {})).toEqual(cardKey(false));
		expect(refunds.create).not.toHaveBeenCalled();
		expect(backend.recordKeyRefund).toHaveBeenCalledWith(
			KEY,
			expect.objectContaining({ orderId: ORDER }),
			"re_1",
		);
	});

	it("not found passes through", async () => {
		backend.revealKey.mockResolvedValue({ error: "notFound" });
		expect(await revealKey("k1", {})).toEqual({ error: "notFound" });
	});
});
