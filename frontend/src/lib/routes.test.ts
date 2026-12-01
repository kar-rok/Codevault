import { describe, expect, it } from "vitest";
import { categoryHref, productHref } from "./routes";

describe("routes", () => {
	it("puts categories under /store", () => {
		expect(categoryHref("en", "games")).toBe("/en/store/games");
	});

	it("puts products at the locale root", () => {
		expect(productHref("en", "elden-ring-pc-steam-key-global")).toBe(
			"/en/elden-ring-pc-steam-key-global",
		);
	});
});
