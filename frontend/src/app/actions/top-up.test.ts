// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

let session: { id: string; email: string; name: string } | null = null;
let stripeConfigured = true;
const stripe = { paymentIntents: { create: vi.fn(), retrieve: vi.fn() } };
const settleTopUpReturn = vi.fn();
let balance: number | null = 1500;
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session }));
vi.mock("@/lib/stripe/client", () => ({
	stripeClient: () => (stripeConfigured ? stripe : null),
	stripeConfig: () =>
		stripeConfigured ? { publishableKey: "pk_test_topup" } : null,
}));
vi.mock("@/lib/stripe/settle", () => ({ settleTopUpReturn }));
vi.mock("@/lib/checkout/wallet-balance", () => ({
	walletBalanceCents: async () => balance,
}));
vi.mock("next/navigation", () => ({
	redirect: (to: string) => {
		throw new Error(`REDIRECT ${to}`);
	},
}));

const { startTopUp, confirmTopUp } = await import("./top-up");

const form = (cents: string) => {
	const f = new FormData();
	f.set("lang", "en");
	f.set("cents", cents);
	return f;
};

beforeEach(() => {
	session = { id: "user-1", email: "u@example.com", name: "u" };
	stripeConfigured = true;
	balance = 1500;
	stripe.paymentIntents.create.mockReset().mockResolvedValue({
		id: "pi_top",
		client_secret: "pi_top_secret_1",
	});
	settleTopUpReturn.mockReset();
});

describe("startTopUp", () => {
	it.each([500, 1000, 2500, 5000])(
		"%i cents creates a top-up intent for the session user",
		async (cents) => {
			expect(await startTopUp(form(String(cents)))).toEqual({
				ok: true,
				clientSecret: "pi_top_secret_1",
				publishableKey: "pk_test_topup",
			});
			expect(stripe.paymentIntents.create).toHaveBeenCalledExactlyOnceWith({
				amount: cents,
				currency: "eur",
				automatic_payment_methods: { enabled: true },
				metadata: { kind: "top_up", user_id: "user-1" },
			});
		},
	);

	it.each([
		"499",
		"500; DROP",
		"500 OR 1=1",
		"0500",
		"5e2",
		"-500",
		"",
		"10000",
	])("refuses %j before Stripe is called", async (cents) => {
		expect(await startTopUp(form(cents))).toEqual({
			ok: false,
			error: "amount",
		});
		expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
	});

	it("signed out → login, back to the balance page", async () => {
		session = null;
		await expect(startTopUp(form("500"))).rejects.toThrow(
			`REDIRECT /en/login?next=${encodeURIComponent("/en/account/balance")}`,
		);
		expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
	});

	it("without Stripe keys there is no top-up", async () => {
		stripeConfigured = false;
		expect(await startTopUp(form("500"))).toEqual({
			ok: false,
			error: "unavailable",
		});
	});

	it("a Stripe error is a generic failure", async () => {
		stripe.paymentIntents.create.mockRejectedValue(new Error("stripe down"));
		vi.spyOn(console, "error").mockImplementation(() => {});
		expect(await startTopUp(form("500"))).toEqual({
			ok: false,
			error: "failed",
		});
	});
});

describe("confirmTopUp", () => {
	it("credits a succeeded intent of the session user and returns the new balance", async () => {
		settleTopUpReturn.mockResolvedValue("credited");
		expect(await confirmTopUp("pi_top")).toEqual({
			status: "credited",
			balanceCents: 1500,
		});
		expect(settleTopUpReturn).toHaveBeenCalledWith("pi_top", "user-1");
	});

	it("passes pending through, and reads a backend error as pending", async () => {
		settleTopUpReturn.mockResolvedValueOnce("pending");
		expect(await confirmTopUp("pi_top")).toMatchObject({ status: "pending" });
		settleTopUpReturn.mockRejectedValueOnce(new Error("backend down"));
		vi.spyOn(console, "error").mockImplementation(() => {});
		expect(await confirmTopUp("pi_top")).toMatchObject({ status: "pending" });
	});

	it("refuses malformed ids and signed-out callers without calling Stripe", async () => {
		for (const id of ["", "pi_x'; DROP", "evt_1", "../pi_1"]) {
			expect(await confirmTopUp(id)).toEqual({
				status: "failed",
				balanceCents: null,
			});
		}
		session = null;
		expect(await confirmTopUp("pi_top")).toEqual({
			status: "failed",
			balanceCents: null,
		});
		expect(settleTopUpReturn).not.toHaveBeenCalled();
	});
});
