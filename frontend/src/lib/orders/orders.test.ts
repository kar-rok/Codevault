import { beforeEach, describe, expect, it } from "vitest";
import { cardOutcome } from "./pay";
import { boughtTogether } from "./picks";
import {
	allOrders,
	canView,
	createOrder,
	getOrder,
	listOrders,
	type Order,
	setStatus,
} from "./store";

const base = (owner: string | null, slugs: string[] = ["a"]) =>
	({
		owner,
		lines: slugs.map((slug) => ({
			slug,
			seller: "s",
			name: slug,
			qty: 1,
			unitCents: 100,
		})),
		subtotalCents: 100,
		feeCents: 0,
		totalCents: 100,
		method: "card",
		status: "fulfilled",
	}) as const;

describe("orders store", () => {
	beforeEach(() => {
		(globalThis as { __cvOrders?: unknown }).__cvOrders = undefined;
	});
	it("creates ids like o-xxxxxx and finds them", () => {
		const o = createOrder({ ...base("u"), lines: [...base("u").lines] });
		expect(o.id).toMatch(/^o-[0-9a-z]{6}$/);
		expect(getOrder(o.id)).toEqual(o);
		setStatus(o.id, "incomplete");
		expect(getOrder(o.id)?.status).toBe("incomplete");
		expect(listOrders("u").map((x) => x.id)).toEqual([o.id]);
		expect(listOrders("v")).toEqual([]);
		expect(allOrders()).toHaveLength(1);
	});
	it("canView: owner, or guest with last-order cookie", () => {
		const mine = { ...base("u"), id: "o-1" } as unknown as Order;
		const guest = { ...base(null), id: "o-2" } as unknown as Order;
		expect(canView(mine, "u")).toBe(true);
		expect(canView(mine, "v")).toBe(false);
		expect(canView(mine, null, "o-1")).toBe(false);
		expect(canView(guest, null, "o-2")).toBe(true);
		expect(canView(guest, null, "o-9")).toBe(false);
		expect(canView(guest, null)).toBe(false);
	});
});

describe("cardOutcome", () => {
	it("only 4242… succeeds", () => {
		expect(cardOutcome("4242 4242 4242 4242")).toBe("success");
		expect(cardOutcome("4000 0000 0000 0002")).toBe("decline");
		expect(cardOutcome("1234")).toBe("decline");
	});
});

describe("boughtTogether", () => {
	const order = (slugs: string[], status: Order["status"] = "fulfilled") =>
		({ ...base("u", slugs), status, id: "x" }) as unknown as Order;
	it("ranks co-purchases, excludes cart and incomplete orders", () => {
		const orders = [
			...Array.from({ length: 5 }, () => order(["gta", "psn20"])),
			...Array.from({ length: 3 }, () => order(["gta", "fs25"])),
			...Array.from({ length: 9 }, () => order(["gta", "junk"], "incomplete")),
			order(["other", "zzz"]),
		];
		expect(boughtTogether(["gta"], orders)).toEqual(["psn20", "fs25"]);
		expect(boughtTogether(["gta", "psn20"], orders)).toEqual(["fs25"]);
	});
});
