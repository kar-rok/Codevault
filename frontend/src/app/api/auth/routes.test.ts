// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestMagicLink, resetAuthStore } from "@/lib/auth/store";
import { POST as logout } from "./logout/route";
import { POST as magicLink } from "./magic-link/route";
import { GET as verify } from "./verify/route";

const form = (fields: Record<string, string>) =>
	new Request("http://localhost/api/auth/magic-link", {
		method: "POST",
		body: new URLSearchParams(fields),
	});
const where = (res: Response) => {
	const loc = res.headers.get("location");
	return (
		loc &&
		new URL(loc, "http://localhost").pathname +
			new URL(loc, "http://localhost").search
	);
};

beforeEach(() => {
	resetAuthStore();
	vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("POST /api/auth/magic-link", () => {
	it("valid email → check page, link logged", async () => {
		const res = await magicLink(
			form({ email: "a@b.lt", lang: "en", next: "/en/account" }),
		);
		expect(res.status).toBe(303);
		expect(where(res)).toBe("/en/login/check");
		expect(console.info).toHaveBeenCalledTimes(1);
	});

	it.each(["", "nope", "a@b", "a b@c.lt"])(
		"bad email %j → error, nothing logged",
		async (email) => {
			const res = await magicLink(form({ email, lang: "en" }));
			expect(res.status).toBe(303);
			expect(where(res)).toBe("/en/login?error=email");
			expect(console.info).not.toHaveBeenCalled();
		},
	);

	it("unknown lang → 400", async () => {
		const res = await magicLink(form({ email: "a@b.lt", lang: "xx" }));
		expect(res.status).toBe(400);
	});

	it("SQL-ish email is just rejected or treated as text", async () => {
		const res = await magicLink(
			form({ email: "' OR 1=1;--@x.lt", lang: "en" }),
		);
		expect(res.status).toBe(303);
	});
});

describe("GET /api/auth/verify", () => {
	it("valid → cookie + redirect to next", async () => {
		const url = requestMagicLink(
			"a@b.lt",
			"/en/account/orders",
			"http://localhost",
		);
		const res = await verify(new Request(url));
		expect(res.status).toBe(303);
		expect(where(res)).toBe("/en/account/orders");
		const cookie = res.headers.get("set-cookie") ?? "";
		expect(cookie).toMatch(/^cv_session=[\w-]+/);
		expect(cookie).toMatch(/HttpOnly/i);
		expect(cookie).toMatch(/SameSite=lax/i);
		expect(cookie).toMatch(/Path=\//);
		const again = await verify(new Request(url));
		expect(where(again)).toBe("/en/login?error=link");
	});

	it("missing or unknown token → error", async () => {
		for (const q of ["", "?token=zzz"]) {
			const res = await verify(
				new Request(`http://localhost/api/auth/verify${q}`),
			);
			expect(res.status).toBe(303);
			expect(where(res)).toBe("/en/login?error=link");
			expect(res.headers.get("set-cookie")).toBeNull();
		}
	});
});

describe("POST /api/auth/logout", () => {
	it("clears cookie → home", async () => {
		const res = await logout(
			new Request("http://localhost/api/auth/logout", {
				method: "POST",
				headers: { cookie: "cv_session=abc" },
				body: new URLSearchParams({ lang: "en" }),
			}),
		);
		expect(res.status).toBe(303);
		expect(where(res)).toBe("/en");
		expect(res.headers.get("set-cookie")).toMatch(/cv_session=;.*Max-Age=0/i);
	});
});
