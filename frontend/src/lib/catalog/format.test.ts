import { describe, expect, it } from "vitest";
import { formatEur } from "./format";

describe("formatEur", () => {
	it.each([
		[1018, "€10.18"],
		[0, "€0.00"],
		[5, "€0.05"],
		[123456, "€1,234.56"],
	])("%i cents → %s", (cents, want) => {
		expect(formatEur(cents)).toBe(want);
	});
});
