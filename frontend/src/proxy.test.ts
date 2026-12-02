import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, proxy } from "./proxy";

const req = (path: string) => new NextRequest(`http://localhost${path}`);
const matcher = new RegExp(`^${config.matcher[0]}$`);

describe("proxy", () => {
	it("redirects root to /en", () => {
		const res = proxy(req("/"));
		expect(res?.status).toBe(307);
		expect(res?.headers.get("location")).toBe("http://localhost/en");
	});

	it("prefixes unknown paths with /en", () => {
		expect(proxy(req("/foo"))?.headers.get("location")).toBe(
			"http://localhost/en/foo",
		);
	});

	it("leaves localized paths alone", () => {
		expect(proxy(req("/en"))).toBeUndefined();
		expect(proxy(req("/en/x"))).toBeUndefined();
		expect(proxy(req("/en/checkout/payment"))).toBeUndefined();
	});

	it("forwards the account path so the guard can build next", () => {
		const res = proxy(req("/en/account/orders?x=1"));
		expect(res?.headers.get("x-middleware-request-x-pathname")).toBe(
			"/en/account/orders?x=1",
		);
	});

	it("does not match assets", () => {
		expect(matcher.test("/_next/static/a.js")).toBe(false);
		expect(matcher.test("/favicon.ico")).toBe(false);
		expect(matcher.test("/foo")).toBe(true);
	});
});
