import { describe, expect, it } from "vitest";
import { feeCents, METHODS } from "./fees";

describe("feeCents", () => {
	it.each([
		["card", 1000, 70],
		["apple", 1000, 70],
		["google", 1000, 70],
		["paypal", 1000, 85],
		["bank-seb", 1000, 49],
		["crypto", 1000, 10],
		["crypto", 1050, 11],
		["wallet", 1000, 0],
	] as const)("%s on %i → %i", (m, sub, fee) => {
		expect(feeCents(m, sub)).toBe(fee);
	});
	it("wallet is the only wallet kind, card the only card kind", () => {
		expect(METHODS.filter((m) => m.kind === "wallet").map((m) => m.id)).toEqual(
			["wallet"],
		);
		expect(METHODS.filter((m) => m.kind === "card").map((m) => m.id)).toEqual([
			"card",
		]);
	});
});
