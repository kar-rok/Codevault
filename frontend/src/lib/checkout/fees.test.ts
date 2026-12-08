import { describe, expect, it } from "vitest";
import { feeCents, isMethodId, METHODS } from "./fees";

describe("feeCents", () => {
	it.each([
		["stripe", 1000, 70],
		["stripe", 10000, 430],
		["bank-seb", 1000, 49],
		["bank-swedbank", 1000, 49],
		["bank-luminor", 1000, 49],
		["wallet", 1000, 0],
	] as const)("%s on %i → %i", (m, sub, fee) => {
		expect(feeCents(m, sub)).toBe(fee);
	});

	it("lists wallet, stripe and the three test banks only", () => {
		expect(METHODS.map((m) => m.id)).toEqual([
			"wallet",
			"stripe",
			"bank-swedbank",
			"bank-seb",
			"bank-luminor",
		]);
		for (const removed of ["card", "crypto", "paypal", "apple", "google"]) {
			expect(isMethodId(removed)).toBe(false);
		}
	});

	it("labels the mock banks as test banks", () => {
		for (const m of METHODS.filter((m) => m.kind === "provider")) {
			expect(m.label).toMatch(/\(test bank\)$/);
		}
	});
});
