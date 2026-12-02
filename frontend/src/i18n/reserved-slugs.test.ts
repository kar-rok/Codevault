import { describe, expect, it } from "vitest";
import { isCategorySlug, isProductSlug } from "./reserved-slugs";

describe("slug checks", () => {
	it.each(["store", "all"])("reserves %s", (slug) => {
		expect(isProductSlug(slug)).toBe(false);
		expect(isCategorySlug(slug)).toBe(false);
	});

	it("allows readable product slugs up to 128 chars", () => {
		expect(isProductSlug("elden-ring-pc-steam-key-global")).toBe(true);
		expect(isProductSlug("a".repeat(128))).toBe(true);
		expect(isProductSlug("a".repeat(129))).toBe(false);
	});

	it.each(["login", "en", "Elden", "a--b", "-a", ""])("rejects %s", (slug) => {
		expect(isProductSlug(slug)).toBe(false);
	});
});
