import { describe, expect, it } from "vitest";
import { cardOutcome } from "./pay";

describe("cardOutcome", () => {
	it("only 4242… succeeds", () => {
		expect(cardOutcome("4242 4242 4242 4242")).toBe("success");
		expect(cardOutcome("4000 0000 0000 0002")).toBe("decline");
		expect(cardOutcome("1234")).toBe("decline");
	});
});
