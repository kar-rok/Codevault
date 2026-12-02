import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { requestMagicLink } from "@/lib/auth/store";
import { getAccountCart } from "@/lib/cart/store";
import { GET } from "./route";

describe("GET /api/auth/verify", () => {
	beforeEach(() => {
		(globalThis as { __cvCart?: unknown }).__cvCart = undefined;
	});
	it("merges the guest cart and clears the cookie", async () => {
		const link = requestMagicLink("test@example.com", "/en", "http://x");
		const req = new NextRequest(link, {
			headers: {
				cookie: `cv_cart=${encodeURIComponent(
					JSON.stringify([{ slug: "a", vendor: "s", qty: 2 }]),
				)}`,
			},
		});
		const res = await GET(req);
		expect(res.status).toBe(303);
		const setCookie = res.headers.getSetCookie().join("\n");
		expect(setCookie).toMatch(/cv_session=/);
		expect(setCookie).toMatch(
			/cv_cart=;.*Max-Age=0|cv_cart=;.*Expires=Thu, 01 Jan 1970/,
		);
		expect(getAccountCart("test_user")).toEqual([
			{ slug: "a", vendor: "s", qty: 2 },
		]);
	});
});
