import { describe, expect, it } from "vitest";
import type { OrderView, OwnedKey } from "./backend";
import {
	formatDateTime,
	methodLabel,
	paymentHeadline,
	productRows,
} from "./details";

const order = (over: Partial<OrderView> = {}): OrderView => ({
	id: "o-abcdefabcdef",
	status: "fulfilled",
	method: "bank-seb",
	email: "a@b.lt",
	subtotalCents: 999,
	discountCents: 0,
	discountCode: "",
	feeCents: 70,
	totalCents: 1069,
	createdAt: "2026-12-02T10:00:00.000Z",
	paidAt: null,
	declineReason: null,
	paymentIntentId: "",
	items: [
		{
			slug: "hades",
			name: "Hades",
			vendor: "PixelVault",
			qty: 1,
			unitCents: 999,
			imageKey: "covers/hades.webp",
		},
	],
	keys: [],
	...over,
});

const key = (over: Partial<OwnedKey>): OwnedKey => ({
	id: "k-aaaaaaaaaaaa",
	productName: "Hades",
	vendor: "PixelVault",
	unitCents: 999,
	state: "unrevealed",
	code: "",
	refundCents: 979,
	refundTo: "wallet",
	refundOwed: false,
	imageKey: "covers/hades.webp",
	...over,
});

describe("paymentHeadline", () => {
	it("maps each order status to a payment headline", () => {
		expect(paymentHeadline(order({ status: "fulfilled" }))).toBe("paid");
		expect(paymentHeadline(order({ status: "incomplete" }))).toBe("incomplete");
		expect(paymentHeadline(order({ status: "declined" }))).toBe("failed");
		expect(paymentHeadline(order({ status: "paid_unfulfilled" }))).toBe(
			"refunded",
		);
	});
});

describe("productRows", () => {
	it("shows a status per key, or per item without keys", () => {
		const mixed = order({
			keys: [
				key({ id: "k-1", state: "refunded", refundCents: 979 }),
				key({ id: "k-2", state: "revealed", productName: "Celeste" }),
				key({
					id: "k-3",
					state: "refunded",
					refundTo: "card",
					refundCents: 999,
					refundOwed: true,
				}),
				key({ id: "k-4", state: "unrevealed", imageKey: null }),
			],
		});
		expect(productRows(mixed)).toEqual([
			expect.objectContaining({
				key: "k-1",
				status: "returned",
				refundCents: 979,
				refundOwed: false,
			}),
			expect.objectContaining({
				key: "k-2",
				name: "Celeste",
				status: "delivered",
			}),
			expect.objectContaining({
				key: "k-3",
				status: "returned",
				refundCents: 999,
				refundOwed: true,
			}),
			expect.objectContaining({
				key: "k-4",
				status: "delivered",
				imageKey: null,
			}),
		]);

		const declined = order({
			status: "declined",
			items: [
				{
					slug: "hades",
					name: "Hades",
					vendor: "PixelVault",
					qty: 1,
					unitCents: 999,
					imageKey: null,
				},
				{
					slug: "celeste",
					name: "Celeste",
					vendor: "GameNest",
					qty: 2,
					unitCents: 500,
					imageKey: "covers/celeste.webp",
				},
			],
		});
		const rows = productRows(declined);
		expect(rows).toHaveLength(2);
		expect(rows.map((r) => r.status)).toEqual([
			"not_delivered",
			"not_delivered",
		]);
		expect(rows[1]).toMatchObject({
			name: "Celeste",
			vendor: "GameNest",
			unitCents: 500,
			qty: 2,
			imageKey: "covers/celeste.webp",
		});
	});

	it("marks the items of an unpaid order as payment incomplete", () => {
		expect(
			productRows(order({ status: "incomplete" })).map((r) => r.status),
		).toEqual(["incomplete"]);
		expect(
			productRows(order({ status: "paid_unfulfilled" })).map((r) => r.status),
		).toEqual(["not_delivered"]);
	});
});

describe("labels", () => {
	it("names the payment method, falling back to its id", () => {
		expect(methodLabel("bank-seb")).toBe("SEB (test bank)");
		expect(methodLabel("crypto")).toBe("crypto");
	});

	it("formats a time in UTC for the locale", () => {
		expect(formatDateTime("2026-12-02T10:05:00.000Z", "en")).toBe(
			"Dec 2, 2026, 10:05 AM UTC",
		);
	});
});
