import { describe, expect, it } from "vitest";
import { pricedCart, pricedLine } from "../../../test/cart-fixtures";
import { MAX_QTY } from "./line";
import { applyCartChange } from "./optimistic";

const line = pricedLine({ qty: 2, unitCents: 500, lineCents: 1000 });
const cart = pricedCart([line, pricedLine({ slug: "hades", lineCents: 1000 })]);
const key = { slug: line.slug, vendor: line.vendor };

describe("applyCartChange", () => {
	it("adds a unit to a line already in the cart", () => {
		const next = applyCartChange(cart, { kind: "add", ...key });
		expect(next.lines[0]).toMatchObject({ qty: 3, lineCents: 1500 });
		expect(next.count).toBe(cart.count + 1);
		expect(next.subtotalCents).toBe(cart.subtotalCents + 500);
	});

	it("counts a unit of an offer it cannot price yet", () => {
		const next = applyCartChange(cart, {
			kind: "add",
			slug: "new",
			vendor: null,
		});
		expect(next.count).toBe(cart.count + 1);
		expect(next.lines).toEqual(cart.lines);
	});

	it("sets an absolute quantity, capped", () => {
		expect(
			applyCartChange(cart, { kind: "qty", ...key, qty: 5 }).lines[0].qty,
		).toBe(5);
		expect(
			applyCartChange(cart, { kind: "qty", ...key, qty: 99 }).lines[0].qty,
		).toBe(MAX_QTY);
	});

	it("drops a line set below one or removed", () => {
		for (const change of [
			{ kind: "qty" as const, ...key, qty: 0 },
			{ kind: "remove" as const, ...key },
		]) {
			const next = applyCartChange(cart, change);
			expect(next.lines.map((l) => l.slug)).toEqual(["hades"]);
			expect(next.count).toBe(1);
		}
	});

	it("caps an add at the maximum quantity", () => {
		const full = pricedCart([pricedLine({ qty: MAX_QTY })]);
		expect(applyCartChange(full, { kind: "add", ...key }).lines[0].qty).toBe(
			MAX_QTY,
		);
	});
});
