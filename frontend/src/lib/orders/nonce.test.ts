import { describe, expect, it } from "vitest";
import { consumeNonce, issueNonce } from "./nonce";

describe("nonce", () => {
	it("is consumed once and expires", () => {
		const n = issueNonce();
		expect(consumeNonce(n)).toBe(true);
		expect(consumeNonce(n)).toBe(false);
		expect(consumeNonce("unknown")).toBe(false);
		const old = issueNonce(0);
		expect(consumeNonce(old)).toBe(false);
	});
});
