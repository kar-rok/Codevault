import { beforeEach, describe, expect, it } from "vitest";
import { ACCOUNT_TTL_MS, getAccountCart, setAccountCart } from "./store";

const line = [{ slug: "a", vendor: "s", qty: 1 }];
const DAY = 86_400_000;

describe("account cart store", () => {
	beforeEach(() => {
		(globalThis as { __cvCart?: unknown }).__cvCart = undefined;
	});
	it("TTL is 3 days", () => expect(ACCOUNT_TTL_MS).toBe(3 * DAY));
	it("expires after 3 days", () => {
		setAccountCart("u", line, 0);
		expect(getAccountCart("u", 3 * DAY - 1)).toEqual(line);
		expect(getAccountCart("u", 3 * DAY + 1)).toEqual([]);
	});
	it("resets TTL on change", () => {
		setAccountCart("u", line, 0);
		setAccountCart("u", line, 2 * DAY);
		expect(getAccountCart("u", 4 * DAY)).toEqual(line);
	});
	it("separates users", () => {
		setAccountCart("u", line, 0);
		expect(getAccountCart("v", 0)).toEqual([]);
	});
});
