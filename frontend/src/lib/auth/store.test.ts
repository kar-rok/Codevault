// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	consumeMagicLink,
	dropSession,
	lookupSession,
	requestMagicLink,
	resetAuthStore,
} from "./store";

const tokenOf = (url: string) => new URL(url).searchParams.get("token") ?? "";

describe("mock magic link store", () => {
	beforeEach(() => {
		resetAuthStore();
		vi.spyOn(console, "info").mockImplementation(() => {});
	});

	it("builds a verify link and logs it once", () => {
		const url = requestMagicLink("a@b.lt", "/en/account", "http://x");
		expect(url).toMatch(/^http:\/\/x\/api\/auth\/verify\?token=[\w-]{43}$/);
		expect(console.info).toHaveBeenCalledTimes(1);
		expect(String(vi.mocked(console.info).mock.calls[0])).toContain(url);
	});

	it("opens a test_user session once", () => {
		const t = tokenOf(requestMagicLink(" A@B.lt ", "/en/x", "http://x"));
		const res = consumeMagicLink(t);
		expect(res?.next).toBe("/en/x");
		expect(lookupSession(res?.sessionId)).toEqual({
			username: "test_user",
			email: "a@b.lt",
		});
		expect(consumeMagicLink(t)).toBeNull();
	});

	it("expires after 5 minutes", () => {
		const t = tokenOf(requestMagicLink("a@b.lt", "/en", "http://x"));
		expect(consumeMagicLink(t, Date.now() + 5 * 60_000 + 1)).toBeNull();
	});

	it("rejects unknown tokens and sessions", () => {
		expect(consumeMagicLink("nope")).toBeNull();
		expect(lookupSession("nope")).toBeNull();
		expect(lookupSession(undefined)).toBeNull();
	});

	it("drops a session", () => {
		const t = tokenOf(requestMagicLink("a@b.lt", "/en", "http://x"));
		const id = consumeMagicLink(t)?.sessionId as string;
		dropSession(id);
		expect(lookupSession(id)).toBeNull();
	});
});
