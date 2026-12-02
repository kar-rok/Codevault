import { describe, expect, it } from "vitest";
import { safeNext } from "./next-path";

describe("safeNext", () => {
	it.each([
		["/en/account/orders", "/en/account/orders"],
		["//evil.com", "/en/account"],
		["/en//evil.com", "/en/account"],
		["/en/\\evil.com", "/en/account"],
		["https://x", "/en/account"],
		["/fr/x", "/en/account"],
		["", "/en/account"],
		[null, "/en/account"],
	])("%s → %s", (next, want) => expect(safeNext("en", next)).toBe(want));
});
