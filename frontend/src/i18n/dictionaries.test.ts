import { describe, expect, it } from "vitest";
import { getDictionary, hasLocale } from "./dictionaries";

describe("dictionaries", () => {
	it("knows supported locales", () => {
		expect(hasLocale("en")).toBe(true);
		expect(hasLocale("de")).toBe(false);
	});

	it("loads the en dictionary", async () => {
		const dict = await getDictionary("en");
		expect(dict.home.topGames).toBe("Top games");
	});
});
