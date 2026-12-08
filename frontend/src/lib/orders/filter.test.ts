import { describe, expect, it } from "vitest";
import type { OrderView } from "./backend";
import { filterOrders, normalizeQuery } from "./filter";

const order = (id: string, ...names: string[]): OrderView => ({
	id,
	status: "fulfilled",
	method: "wallet",
	email: "a@b.lt",
	subtotalCents: 1000,
	discountCents: 0,
	discountCode: "",
	feeCents: 0,
	totalCents: 1000,
	createdAt: "2026-12-02T10:00:00.000Z",
	paidAt: null,
	declineReason: null,
	paymentIntentId: "",
	items: names.map((name, i) => ({
		slug: `p${i}`,
		name,
		vendor: "PixelVault",
		qty: 1,
		unitCents: 1000,
		imageKey: null,
	})),
	keys: [],
});

const orders = [
	order("o-aaaaaaaaaaaa", "Hades", "Celeste"),
	order("o-bbbbbbbbbbbb", "Elden Ring"),
];
const ids = (list: OrderView[]) => list.map((o) => o.id);

describe("normalizeQuery", () => {
	it("trims, takes the first value and caps the length", () => {
		expect(normalizeQuery(undefined)).toBe("");
		expect(normalizeQuery("  x ")).toBe("x");
		expect(normalizeQuery(["first", "second"])).toBe("first");
		expect(normalizeQuery([])).toBe("");
		expect(normalizeQuery("a".repeat(150))).toHaveLength(100);
	});

	it("drops control and format characters and collapses whitespace", () => {
		expect(normalizeQuery("a\u0000b\u200Bc")).toBe("abc");
		expect(normalizeQuery("a \t\n b")).toBe("a b");
		expect(normalizeQuery("a \u200B b")).toBe("a b");
		expect(normalizeQuery("\u202Eevil\u202C")).toBe("evil");
	});
});

describe("filterOrders", () => {
	it("keeps every order for an empty query", () => {
		expect(filterOrders(orders, "")).toBe(orders);
	});

	it("matches product names case-insensitively", () => {
		expect(ids(filterOrders(orders, "hAdEs"))).toEqual(["o-aaaaaaaaaaaa"]);
		expect(ids(filterOrders(orders, "ring"))).toEqual(["o-bbbbbbbbbbbb"]);
	});

	it("matches a fragment of the order id", () => {
		expect(ids(filterOrders(orders, "O-BBBB"))).toEqual(["o-bbbbbbbbbbbb"]);
	});

	it("treats metacharacters as text", () => {
		for (const q of [
			"%",
			"'; DROP TABLE orders;--",
			"<script>",
			"(.*",
			"[",
			"\\",
		]) {
			expect(() => filterOrders(orders, q), q).not.toThrow();
			expect(filterOrders(orders, q), q).toEqual([]);
		}
		const odd = [...orders, order("o-cccccccccccc", "Regex (.*) Simulator")];
		expect(ids(filterOrders(odd, "(.*"))).toEqual(["o-cccccccccccc"]);
	});
});
