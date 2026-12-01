import { afterEach, describe, expect, it, vi } from "vitest";
import { viewerCountry } from "./index";

describe("viewerCountry", () => {
	afterEach(() => vi.unstubAllEnvs());

	it("defaults to LT", () => {
		vi.stubEnv("VIEWER_COUNTRY", undefined);
		expect(viewerCountry()).toBe("LT");
	});

	it("uppercases and trims", () => {
		vi.stubEnv("VIEWER_COUNTRY", " us ");
		expect(viewerCountry()).toBe("US");
	});

	it("rejects anything but two letters", () => {
		vi.stubEnv("VIEWER_COUNTRY", "USA");
		expect(() => viewerCountry()).toThrow(/VIEWER_COUNTRY/);
	});
});
