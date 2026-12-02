import { describe, expect, it } from "vitest";
import {
	addTo,
	MAX_LINES,
	mergeLines,
	parseCookie,
	removeFrom,
	sanitize,
	setQtyIn,
} from "./line";

const many = (n: number) =>
	Array.from({ length: n }, (_, i) => ({ slug: `p${i}`, vendor: "s", qty: 1 }));

describe("sanitize / parseCookie", () => {
	it("drops bad JSON", () => {
		expect(parseCookie("{nope")).toEqual([]);
		expect(parseCookie(undefined)).toEqual([]);
		expect(parseCookie('{"a":1}')).toEqual([]);
	});
	it("clamps qty to 10", () => {
		expect(sanitize([{ slug: "a", vendor: "s", qty: 999 }])).toEqual([
			{ slug: "a", vendor: "s", qty: 10 },
		]);
	});
	it("maps a legacy seller cookie field to vendor", () => {
		expect(sanitize([{ slug: "a", seller: "V", qty: 1 }])).toEqual([
			{ slug: "a", vendor: "V", qty: 1 },
		]);
	});
	it("truncates to 20 lines", () => {
		expect(sanitize(many(25))).toHaveLength(MAX_LINES);
	});
	it("drops invalid lines", () => {
		expect(
			sanitize([
				{ slug: "a", qty: 1 },
				{ slug: 5, vendor: "s", qty: 1 },
				{ slug: "b", vendor: "s", qty: 0 },
				{ slug: "c", vendor: "s", qty: 1.5 },
				null,
				{ slug: "ok", vendor: "s", qty: 2 },
			]),
		).toEqual([{ slug: "ok", vendor: "s", qty: 2 }]);
	});
	it("merges duplicates", () => {
		expect(
			sanitize([
				{ slug: "a", vendor: "s", qty: 6 },
				{ slug: "a", vendor: "s", qty: 6 },
			]),
		).toEqual([{ slug: "a", vendor: "s", qty: 10 }]);
	});
});

describe("mutations", () => {
	it("addTo increments and caps", () => {
		let l = addTo([], "a", "s");
		l = addTo(l, "a", "s", 20);
		expect(l).toEqual([{ slug: "a", vendor: "s", qty: 10 }]);
	});
	it("ignores a 21st line", () => {
		expect(addTo(many(20), "new", "s")).toHaveLength(20);
	});
	it("setQtyIn 0 removes, else clamps", () => {
		const l = addTo([], "a", "s");
		expect(setQtyIn(l, "a", "s", 0)).toEqual([]);
		expect(setQtyIn(l, "a", "s", 50)[0].qty).toBe(10);
	});
	it("removeFrom", () => {
		expect(removeFrom(addTo([], "a", "s"), "a", "s")).toEqual([]);
	});
	it("mergeLines adds capped", () => {
		expect(
			mergeLines(
				[{ slug: "a", vendor: "s", qty: 7 }],
				[
					{ slug: "a", vendor: "s", qty: 7 },
					{ slug: "b", vendor: "t", qty: 1 },
				],
			),
		).toEqual([
			{ slug: "a", vendor: "s", qty: 10 },
			{ slug: "b", vendor: "t", qty: 1 },
		]);
	});
});
