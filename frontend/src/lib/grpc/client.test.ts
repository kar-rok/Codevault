// @vitest-environment node
import { describe, expect, it } from "vitest";
import { randomNumberClient } from "./client";

describe("randomNumberClient", () => {
	it("reuses one client across calls", () => {
		expect(randomNumberClient()).toBe(randomNumberClient());
	});
});
