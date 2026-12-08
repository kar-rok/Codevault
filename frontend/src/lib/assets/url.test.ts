import { describe, expect, it } from "vitest";
import { assetURL } from "./url";

describe("assetURL", () => {
	it("joins base and key with a single slash", () => {
		expect(assetURL("covers/a.webp", "https://cdn.x/")).toBe(
			"https://cdn.x/covers/a.webp",
		);
		expect(assetURL("covers/a.webp", "https://cdn.x")).toBe(
			"https://cdn.x/covers/a.webp",
		);
	});

	it("gives null without a key", () => {
		expect(assetURL(null)).toBeNull();
		expect(assetURL("", "https://cdn.x")).toBeNull();
	});

	it("defaults to the dev MinIO bucket", () => {
		expect(assetURL("covers/a.webp")).toBe(
			"http://localhost:9100/codevault-assets/covers/a.webp",
		);
	});
});
