import { describe, expect, it } from "vitest";
import { categoryHref, productHref, searchHref } from "./routes";

describe("routes", () => {
	it("puts categories under /store", () => {
		expect(categoryHref("en", "games")).toBe("/en/store/games");
	});

	it("puts products at the locale root", () => {
		expect(productHref("en", "elden-ring-pc-steam-key-global")).toBe(
			"/en/elden-ring-pc-steam-key-global",
		);
	});

	it("puts search under /all with encoded text", () => {
		expect(searchHref("en", "a b&c")).toBe("/en/all?text=a%20b%26c");
	});
});
