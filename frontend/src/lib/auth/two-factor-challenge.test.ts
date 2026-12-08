import { describe, expect, it } from "vitest";
import { challengeURL } from "./two-factor-challenge";

describe("challengeURL", () => {
	it.each([
		[
			"http://localhost:3124/en/account/keys",
			"/en/login/2fa?next=%2Fen%2Faccount%2Fkeys",
		],
		["/en/cart?x=1", "/en/login/2fa?next=%2Fen%2Fcart%3Fx%3D1"],
		["//evil.com", "/en/login/2fa?next=%2Fen%2Faccount"],
		["https://evil.com/en/account", "/en/login/2fa?next=%2Fen%2Faccount"],
		["/en/\\evil.com", "/en/login/2fa?next=%2Fen%2Faccount"],
		[null, "/en/login/2fa?next=%2Fen%2Faccount"],
		["/xx/account", "/en/login/2fa?next=%2Fen%2Faccount"],
	])("%s leads to %s", (location, want) => {
		expect(challengeURL(location, "http://localhost:3124")).toBe(want);
	});
});
