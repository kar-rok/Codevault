// @vitest-environment node
import { Code, ConnectError } from "@connectrpc/connect";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The real backend client wrapper, with GetOrder/RevealKey/ReturnKey standing
// in for the Go service: the key belongs to another user, so every call made
// with this caller's proofs is NotFound (backend owns.go rule, pinned by
// TestGetOrderOwnership).
const OTHER_KEY = "k-auditother01";
const notOwned = () => {
	throw new ConnectError("not found", Code.NotFound);
};
const orders = {
	revealKey: vi.fn(notOwned),
	returnKey: vi.fn(notOwned),
	getOrder: vi.fn(notOwned),
	getOrderByToken: vi.fn(notOwned),
};
vi.mock("@/lib/grpc/client", () => ({ ordersClient: () => orders }));
vi.mock("next/headers", () => ({
	cookies: async () => ({
		get: (name: string) =>
			name === "cv_last_order" ? { value: "o-mine00mine00" } : undefined,
	}),
}));

const { revealKey, returnKey } = await import("./keys");

describe("key actions on someone else's key", () => {
	beforeEach(() => vi.clearAllMocks());

	it("returning or revealing another user's key is notFound", async () => {
		for (const action of [revealKey, returnKey]) {
			for (const claim of [{}, { token: "x".repeat(43) }]) {
				expect(await action(OTHER_KEY, claim)).toEqual({ error: "notFound" });
			}
		}
		// Only server-built proofs reach the backend: the browser's own last
		// order and the url token, never an order id from the client.
		expect(orders.revealKey).toHaveBeenCalledWith({
			keyId: OTHER_KEY,
			owner: { orderId: "o-mine00mine00", token: "" },
		});
		await revealKey(OTHER_KEY, { orderId: "o-auditother01" } as never);
		expect(orders.revealKey).toHaveBeenLastCalledWith({
			keyId: OTHER_KEY,
			owner: { orderId: "o-mine00mine00", token: "" },
		});
	});
});
