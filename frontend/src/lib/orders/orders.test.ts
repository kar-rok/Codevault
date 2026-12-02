import { describe, expect, it } from "vitest";
import { cardOutcome } from "./pay";
import { boughtTogether, type PastOrder } from "./picks";

describe("cardOutcome", () => {
	it("only 4242… succeeds", () => {
		expect(cardOutcome("4242 4242 4242 4242")).toBe("success");
		expect(cardOutcome("4000 0000 0000 0002")).toBe("decline");
		expect(cardOutcome("1234")).toBe("decline");
	});
});

describe("boughtTogether", () => {
	const order = (slugs: string[], status = "fulfilled"): PastOrder => ({
		status,
		lines: slugs.map((slug) => ({ slug })),
	});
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
