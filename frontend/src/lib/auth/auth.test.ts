// @vitest-environment node
import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError } from "@connectrpc/connect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAccountCart } from "@/lib/cart/store";
import { createAuth, type Schedule } from "./auth";
import type { AuthEnv } from "./auth-env";
import { fakeStore } from "./fake-store";
import { safeNext } from "./next-path";

const BASE = "http://localhost:3124";
const env: AuthEnv = {
	production: false,
	secret: "s".repeat(40),
	baseURL: BASE,
	turnstileSiteKey: "turnstile-site",
	turnstileSecretKey: "turnstile-secret",
	emailFrom: "Codevault <no-reply@codevault.example>",
};

let fake: ReturnType<typeof fakeStore>;
let auth: ReturnType<typeof createAuth>;
let logged: string[];
let captchaOk: boolean;
let background: Promise<void>[];
const schedule: Schedule = (task) => {
	background.push(task());
};

const signIn = async (
	body: Record<string, unknown>,
	headers: Record<string, string> = { "x-captcha-response": "token" },
) => {
	const res = await auth.handler(
		new Request(`${BASE}/api/auth/sign-in/magic-link`, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				origin: BASE,
				"x-real-ip": "203.0.113.7",
				...headers,
			},
			body: JSON.stringify(body),
		}),
	);
	await Promise.all(background);
	return res;
};
const post = (
	path: string,
	headers: Record<string, string>,
	body: unknown = {},
) =>
	auth.handler(
		new Request(`${BASE}/api/auth${path}`, {
			method: "POST",
			headers: { "content-type": "application/json", origin: BASE, ...headers },
			body: typeof body === "string" ? body : JSON.stringify(body),
		}),
	);
const demoSignIn = (
	headers: Record<string, string> = { "x-captcha-response": "token" },
	body: unknown = {},
) =>
	post(
		"/sign-in/demo",
		{ "x-real-ip": "203.0.113.7", "user-agent": "Firefox", ...headers },
		body,
	);
const sessionCookie = (res: Response) =>
	res.headers
		.getSetCookie()
		.find((c) => c.startsWith("better-auth.session_token="))
		?.split(";")[0] ?? "";
const sentUrl = () => {
	const line = logged.at(-1) ?? "";
	return new URL(line.slice(line.indexOf("http")));
};

beforeEach(() => {
	fake = fakeStore();
	background = [];
	auth = createAuth(fake.client, env, schedule);
	logged = [];
	captchaOk = true;
	vi.spyOn(console, "info").mockImplementation((m: string) => {
		logged.push(m);
	});
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => Response.json({ success: captchaOk })),
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("magic link sign-in", () => {
	it("a new address gets a link but no user yet", async () => {
		const res = await signIn({ email: "new@b.lt", callbackURL: "/en/account" });
		expect(await res.json()).toEqual({ status: true });
		expect(logged).toHaveLength(1);
		expect(fake.users.size).toBe(0);
		expect(fake.store.checkEmailRateLimit).toHaveBeenCalledWith(
			{ email: "new@b.lt" },
			{ headers: { "x-client-ip": "203.0.113.7" } },
		);
	});

	it("following the link creates the user and a session", async () => {
		await signIn({ email: "new@b.lt", callbackURL: "/en/account" });
		const res = await auth.handler(new Request(sentUrl()));
		expect(res.status).toBe(302);
		expect(res.headers.get("location")).toBe(`${BASE}/en/account`);
		expect(fake.users.size).toBe(1);
		expect(fake.sessions.size).toBe(1);
		const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
		const session = await auth.api.getSession({
			headers: new Headers({ cookie }),
		});
		expect(session?.user.email).toBe("new@b.lt");
	});

	it("stores a hash of the token, and the link still signs in once", async () => {
		await signIn({ email: "new@b.lt", callbackURL: "/en/account" });
		const token = sentUrl().searchParams.get("token") ?? "";
		expect(token).not.toBe("");
		const stored = [...fake.verifications.values()].map((v) =>
			String(v.identifier),
		);
		expect(stored).toHaveLength(1);
		expect(stored[0]).not.toBe(token);
		expect(stored[0]).not.toContain(token);
		const first = await auth.handler(new Request(sentUrl()));
		expect(first.status).toBe(302);
		expect(first.headers.get("location")).toBe(`${BASE}/en/account`);
		expect(fake.sessions.size).toBe(1);
		const again = await auth.handler(new Request(sentUrl()));
		expect(again.headers.get("location") ?? "").toContain("error=");
		expect(fake.sessions.size).toBe(1);
	});

	it("following the link moves the guest cart into the account", async () => {
		await signIn({ email: "cart@b.lt", callbackURL: "/en/cart" });
		const guest = encodeURIComponent(
			JSON.stringify([{ slug: "a", vendor: "s", qty: 2 }]),
		);
		const res = await auth.handler(
			new Request(sentUrl(), { headers: { cookie: `cv_cart=${guest}` } }),
		);
		const [user] = fake.users.values();
		expect(getAccountCart(String(user.id))).toEqual([
			{ slug: "a", vendor: "s", qty: 2 },
		]);
		expect(res.headers.get("set-cookie")).toMatch(/cv_cart=;[^,]*Max-Age=0/);
	});

	it("rate-limited: same answer, nothing sent", async () => {
		fake.store.checkEmailRateLimit.mockResolvedValueOnce({ allowed: false });
		const res = await signIn({ email: "a@b.lt" });
		expect(await res.json()).toEqual({ status: true });
		expect(logged).toHaveLength(0);
	});

	it("rate-limit RPC error: same answer, nothing sent", async () => {
		fake.store.checkEmailRateLimit.mockRejectedValueOnce(new Error("down"));
		const res = await signIn({ email: "a@b.lt" });
		expect(await res.json()).toEqual({ status: true });
		expect(logged).toHaveLength(0);
	});

	it("answers before the background send runs", async () => {
		const pending: (() => Promise<void>)[] = [];
		auth = createAuth(fake.client, env, (task) => {
			pending.push(task);
		});
		const res = await signIn({ email: "a@b.lt" });
		expect(await res.json()).toEqual({ status: true });
		expect(fake.store.checkEmailRateLimit).not.toHaveBeenCalled();
		await Promise.all(pending.map((t) => t()));
		expect(logged).toHaveLength(1);
	});

	it("a failed send is logged without the address or link", async () => {
		const error = vi.mocked(console.error);
		vi.mocked(console.info).mockImplementation(() => {
			throw new Error("boom");
		});
		const res = await signIn({ email: "a@b.lt" });
		expect(await res.json()).toEqual({ status: true });
		expect(JSON.stringify(error.mock.calls)).not.toMatch(/a@b\.lt|token=/);
		expect(error).toHaveBeenCalled();
	});

	it("missing captcha: 4xx, nothing sent", async () => {
		const res = await signIn({ email: "a@b.lt" }, {});
		expect(res.status).toBe(400);
		expect(logged).toHaveLength(0);
		expect(fake.store.checkEmailRateLimit).not.toHaveBeenCalled();
	});

	it("invalid captcha: 4xx, nothing sent", async () => {
		captchaOk = false;
		const res = await signIn({ email: "a@b.lt" });
		expect(res.status).toBe(403);
		expect(logged).toHaveLength(0);
	});

	it("next=//evil.com lands on the default path", async () => {
		await signIn({
			email: "a@b.lt",
			callbackURL: safeNext("en", "//evil.com"),
		});
		expect(sentUrl().searchParams.get("callbackURL")).toBe("/en/account");
	});
});

describe("demo account sign-in", () => {
	it("creates test@codevault once and signs each visitor in with no IP or UA", async () => {
		const first = await demoSignIn();
		const second = await demoSignIn();
		expect(first.status).toBe(200);
		expect(await first.json()).toEqual({ status: true });
		expect(second.status).toBe(200);
		expect([...fake.users.values()]).toEqual([
			expect.objectContaining({
				email: "test@codevault",
				name: "Test user",
				emailVerified: true,
			}),
		]);
		expect(fake.sessions.size).toBe(2);
		for (const s of fake.sessions.values()) {
			expect(s.ipAddress ?? "").toBe("");
			expect(s.userAgent ?? "").toBe("");
		}
		const session = await auth.api.getSession({
			headers: new Headers({ cookie: sessionCookie(first) }),
		});
		expect(session?.user.email).toBe("test@codevault");
		expect(logged).toHaveLength(0);
	});

	it("missing captcha: 400, no user, no session", async () => {
		const res = await demoSignIn({});
		expect(res.status).toBe(400);
		expect(fake.users.size).toBe(0);
		expect(fake.sessions.size).toBe(0);
	});

	it("ignores any body: injection payloads still reach only the demo account", async () => {
		const res = await demoSignIn(undefined, {
			email: "x' OR 1=1--",
			name: "'; DROP TABLE users;--",
		});
		expect(res.status).toBe(200);
		expect([...fake.users.values()].map((u) => [u.email, u.name])).toEqual([
			["test@codevault", "Test user"],
		]);
	});

	it("a first sign-in that loses the create race still signs in", async () => {
		fake.store.createUser.mockImplementationOnce(async () => {
			const at = timestampFromDate(new Date());
			fake.users.set("u-demo", {
				id: "u-demo",
				email: "test@codevault",
				name: "Test user",
				emailVerified: true,
				createdAt: at,
				updatedAt: at,
			});
			throw new ConnectError("exists", Code.AlreadyExists);
		});
		const res = await demoSignIn();
		expect(res.status).toBe(200);
		expect(fake.users.size).toBe(1);
		expect([...fake.sessions.values()][0].userId).toBe("u-demo");
	});

	it("moves the guest cart into the demo account", async () => {
		const guest = encodeURIComponent(
			JSON.stringify([{ slug: "a", vendor: "s", qty: 1 }]),
		);
		const res = await demoSignIn({
			"x-captcha-response": "token",
			cookie: `cv_cart=${guest}`,
		});
		const [user] = fake.users.values();
		expect(getAccountCart(String(user.id))).toEqual([
			{ slug: "a", vendor: "s", qty: 1 },
		]);
		expect(res.headers.get("set-cookie")).toMatch(/cv_cart=;[^,]*Max-Age=0/);
	});

	it.each([
		["/revoke-sessions", {}],
		["/revoke-other-sessions", {}],
		["/revoke-session", { token: "anything" }],
		["/update-user", { name: "Defaced" }],
		["/change-email", { newEmail: "x@b.lt" }],
		["/delete-user", {}],
		["/change-password", { currentPassword: "x", newPassword: "y".repeat(12) }],
		["/update-session", {}],
	])("refuses %s for the shared demo account", async (path, body) => {
		const mine = sessionCookie(await demoSignIn());
		await demoSignIn();
		const res = await post(path, { cookie: mine }, body);
		expect(res.status).toBe(403);
		expect(fake.sessions.size).toBe(2);
		expect([...fake.users.values()][0].name).toBe("Test user");
	});

	it("a store error while checking the account refuses, not allows", async () => {
		const mine = sessionCookie(await demoSignIn());
		await demoSignIn();
		fake.store.getSessionByToken.mockRejectedValueOnce(
			new ConnectError("down", Code.Unavailable),
		);
		const res = await post("/revoke-sessions", { cookie: mine });
		expect(res.status).toBeGreaterThanOrEqual(400);
		expect(fake.sessions.size).toBe(2);
	});

	it("a normal account can still sign all its sessions out", async () => {
		const follow = async () => {
			await signIn({ email: "a@b.lt", callbackURL: "/en/account" });
			return sessionCookie(await auth.handler(new Request(sentUrl())));
		};
		await follow();
		const mine = await follow();
		expect(fake.sessions.size).toBe(2);
		const res = await post("/revoke-sessions", { cookie: mine });
		expect(res.status).toBe(200);
		expect(fake.sessions.size).toBe(0);
	});

	it("a magic link for the demo address sends nothing", async () => {
		await signIn({ email: " TEST@codevault " });
		await signIn({ email: "test@codevault" });
		expect(logged).toHaveLength(0);
		expect(fake.store.checkEmailRateLimit).not.toHaveBeenCalled();
	});
});
