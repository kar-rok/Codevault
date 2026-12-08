// @vitest-environment node
import { createHmac } from "node:crypto";
import { timestampDate } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError } from "@connectrpc/connect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAuth, type Schedule } from "./auth";
import type { AuthEnv } from "./auth-env";
import { fakeStore } from "./fake-store";
import { safeNext } from "./next-path";

type Line = { productSlug: string; vendor: string; qty: number };
type Call = { headers?: Record<string, string> } | undefined;
// Backend carts by the session token each call carries.
const carts = vi.hoisted(() => ({
	byToken: new Map<string, Line[]>(),
	fail: false,
}));
vi.mock("@/lib/grpc/client", () => ({
	cartClient: () => ({
		getCart: async (_: unknown, call: Call) => {
			if (carts.fail) throw new Error("backend down");
			return {
				lines:
					carts.byToken.get(call?.headers?.["x-session-token"] ?? "") ?? [],
			};
		},
		setCart: async ({ lines }: { lines: Line[] }, call: Call) => {
			carts.byToken.set(call?.headers?.["x-session-token"] ?? "", lines);
			return { lines };
		},
	}),
}));

// The one backend cart written, keyed by a real session token.
function mergedCart() {
	expect(carts.byToken.size).toBe(1);
	const [[token, lines]] = carts.byToken;
	expect(token).not.toBe("");
	return lines;
}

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
	carts.byToken.clear();
	carts.fail = false;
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
		expect(mergedCart()).toEqual([{ productSlug: "a", vendor: "s", qty: 2 }]);
		expect(res.headers.get("set-cookie")).toMatch(/cv_cart=;[^,]*Max-Age=0/);
	});

	it("keeps the guest cart cookie when the backend cart fails", async () => {
		carts.fail = true;
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		await signIn({ email: "cart@b.lt", callbackURL: "/en/cart" });
		const guest = encodeURIComponent(
			JSON.stringify([{ slug: "a", vendor: "s", qty: 2 }]),
		);
		const res = await auth.handler(
			new Request(sentUrl(), { headers: { cookie: `cv_cart=${guest}` } }),
		);
		expect(res.headers.get("location")).toBe(`${BASE}/en/cart`);
		expect(res.headers.get("set-cookie") ?? "").not.toMatch(/cv_cart=;/);
		expect(error).toHaveBeenCalledWith(
			"[auth] guest cart merge failed:",
			"backend down",
		);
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

describe("demo sandbox sign-in", () => {
	const DEMO_ADDRESS = /^demo-[0-9a-f]{16}@demo\.codevault\.invalid$/;

	it("gives each sign-in its own provisioned temporary user", async () => {
		const first = await demoSignIn();
		const second = await demoSignIn();
		expect(first.status).toBe(200);
		expect(await first.json()).toEqual({ status: true });
		expect(second.status).toBe(200);
		const users = [...fake.users.values()];
		expect(users).toHaveLength(2);
		expect(users[0].id).not.toBe(users[1].id);
		for (const u of users) {
			expect(String(u.email)).toMatch(DEMO_ADDRESS);
			expect(u).toMatchObject({ name: "Test user", emailVerified: true });
			const expires = timestampDate(u.demoExpiresAt as never).getTime();
			expect(Math.abs(expires - (Date.now() + 86_400_000))).toBeLessThan(
				60_000,
			);
			expect(fake.store.provisionDemoUser).toHaveBeenCalledWith({
				userId: u.id,
			});
		}
		expect(fake.sessions.size).toBe(2);
		const session = await auth.api.getSession({
			headers: new Headers({ cookie: sessionCookie(first) }),
		});
		expect(String(session?.user.email)).toMatch(DEMO_ADDRESS);
		expect(logged).toHaveLength(0);
	});

	it("missing captcha: 400, no user, no session", async () => {
		const res = await demoSignIn({});
		expect(res.status).toBe(400);
		expect(fake.users.size).toBe(0);
		expect(fake.sessions.size).toBe(0);
	});

	it("ignores any body: injection payloads never pick the address or name", async () => {
		const res = await demoSignIn(undefined, {
			email: "x' OR 1=1--",
			name: "'; DROP TABLE users;--",
			demoExpiresAt: "2099-01-01",
		});
		expect(res.status).toBe(200);
		const [user] = fake.users.values();
		expect(String(user.email)).toMatch(DEMO_ADDRESS);
		expect(user.name).toBe("Test user");
	});

	it("moves the guest cart into the demo user", async () => {
		const guest = encodeURIComponent(
			JSON.stringify([{ slug: "a", vendor: "s", qty: 1 }]),
		);
		const res = await demoSignIn({
			"x-captcha-response": "token",
			cookie: `cv_cart=${guest}`,
		});
		expect(mergedCart()).toEqual([{ productSlug: "a", vendor: "s", qty: 1 }]);
		expect(res.headers.get("set-cookie")).toMatch(/cv_cart=;[^,]*Max-Age=0/);
	});

	it.each([
		["/change-email", { newEmail: "x@b.lt" }],
		["/link-social", { provider: "github" }],
		["/delete-user", {}],
		["/change-password", { currentPassword: "x", newPassword: "y".repeat(12) }],
	])("refuses %s for a demo user", async (path, body) => {
		const mine = sessionCookie(await demoSignIn());
		const res = await post(path, { cookie: mine }, body);
		expect(res.status).toBe(403);
		expect(fake.users.size).toBe(1);
	});

	it("lets a demo user edit its own profile and sign its own sessions out", async () => {
		const mine = sessionCookie(await demoSignIn());
		const renamed = await post(
			"/update-user",
			{ cookie: mine },
			{ name: "Ann" },
		);
		expect(renamed.status).toBe(200);
		expect([...fake.users.values()][0].name).toBe("Ann");
		const res = await post("/revoke-sessions", { cookie: mine });
		expect(res.status).toBe(200);
		expect(fake.sessions.size).toBe(0);
	});

	it("a store error while checking the user refuses, not allows", async () => {
		const mine = sessionCookie(await demoSignIn());
		fake.store.getSessionByToken.mockRejectedValueOnce(
			new ConnectError("down", Code.Unavailable),
		);
		const res = await post(
			"/change-email",
			{ cookie: mine },
			{ newEmail: "x@b.lt" },
		);
		expect(res.status).toBeGreaterThanOrEqual(400);
		expect([...fake.users.values()][0].email).toMatch(DEMO_ADDRESS);
	});

	it("signing out deletes the demo user, and its old cookie is signed out", async () => {
		const mine = sessionCookie(await demoSignIn());
		const [user] = fake.users.values();
		const res = await post("/sign-out", { cookie: mine });
		expect(res.status).toBe(200);
		expect(fake.store.deleteDemoUser).toHaveBeenCalledWith({ userId: user.id });
		expect(fake.users.size).toBe(0);
		expect(
			await auth.api.getSession({ headers: new Headers({ cookie: mine }) }),
		).toBeNull();
	});

	it("signing out of a real account deletes nothing", async () => {
		await signIn({ email: "a@b.lt", callbackURL: "/en/account" });
		const mine = sessionCookie(await auth.handler(new Request(sentUrl())));
		await post("/sign-out", { cookie: mine });
		expect(fake.store.deleteDemoUser).not.toHaveBeenCalled();
		expect(fake.users.size).toBe(1);
	});

	it("a cookie whose demo user the cleanup deleted reads as signed out", async () => {
		const mine = sessionCookie(await demoSignIn());
		const [user] = fake.users.values();
		await fake.store.deleteDemoUser({ userId: user.id });
		expect(
			await auth.api.getSession({ headers: new Headers({ cookie: mine }) }),
		).toBeNull();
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

	it("a magic link for a demo address sends nothing", async () => {
		await signIn({ email: " TEST@codevault " });
		await signIn({ email: "test@codevault" });
		await signIn({ email: "x@demo.codevault.invalid" });
		await signIn({ email: "demo-0123456789abcdef@DEMO.codevault.invalid" });
		expect(logged).toHaveLength(0);
		expect(fake.store.checkEmailRateLimit).not.toHaveBeenCalled();
	});
});

describe("OAuth sign-in", () => {
	const githubEnv: AuthEnv = {
		...env,
		github: { clientId: "gh-client", clientSecret: "gh-secret" },
	};
	let githubEmailVerified: boolean;

	// Turnstile, GitHub's token endpoint and its user API, all faked.
	const fakeProviders = () =>
		vi.stubGlobal(
			"fetch",
			vi.fn(async (input: RequestInfo | URL) => {
				const url = String(input instanceof Request ? input.url : input);
				if (url.startsWith("https://github.com/login/oauth/access_token"))
					return Response.json({
						access_token: "gho_test",
						token_type: "bearer",
						scope: "read:user,user:email",
					});
				if (url === "https://api.github.com/user")
					return Response.json({
						id: 4242,
						login: "ann",
						name: "Ann",
						email: "a@b.lt",
						avatar_url: "",
					});
				if (url === "https://api.github.com/user/emails")
					return Response.json([
						{ email: "a@b.lt", primary: true, verified: githubEmailVerified },
					]);
				return Response.json({ success: captchaOk });
			}),
		);

	const startGithub = async (headers = { "x-captcha-response": "token" }) =>
		auth.handler(
			new Request(`${BASE}/api/auth/sign-in/social`, {
				method: "POST",
				headers: {
					"content-type": "application/json",
					origin: BASE,
					...headers,
				},
				body: JSON.stringify({
					provider: "github",
					callbackURL: "/en/account",
				}),
			}),
		);

	// Follows GitHub's redirect back to our callback with the state it was given.
	const finishGithub = async (start: Response) => {
		const { url } = (await start.json()) as { url: string };
		const state = new URL(url).searchParams.get("state") ?? "";
		const cookie = start.headers
			.getSetCookie()
			.map((c) => c.split(";")[0])
			.join("; ");
		return auth.handler(
			new Request(`${BASE}/api/auth/callback/github?code=c0de&state=${state}`, {
				headers: { cookie },
			}),
		);
	};

	const verifiedUser = async () => {
		await signIn({ email: "a@b.lt", callbackURL: "/en/account" });
		await auth.handler(new Request(sentUrl()));
		const [user] = fake.users.values();
		return String(user.id);
	};

	beforeEach(() => {
		githubEmailVerified = true;
		auth = createAuth(fake.client, githubEnv, schedule);
		fakeProviders();
	});

	it("needs a captcha", async () => {
		const res = await startGithub({} as never);
		expect(res.status).toBe(400);
	});

	it("refuses an ID-token sign-in, which would skip the 2FA challenge", async () => {
		auth = createAuth(
			fake.client,
			{ ...githubEnv, google: { clientId: "g", clientSecret: "s" } },
			schedule,
		);
		const res = await auth.handler(
			new Request(`${BASE}/api/auth/sign-in/social`, {
				method: "POST",
				headers: {
					"content-type": "application/json",
					origin: BASE,
					"x-captcha-response": "token",
				},
				body: JSON.stringify({ provider: "google", idToken: { token: "x" } }),
			}),
		);
		expect(res.status).toBe(400);
		expect(res.headers.getSetCookie()).toEqual([]);
	});

	it("links a verified provider email to the existing user and signs in", async () => {
		const userId = await verifiedUser();
		const res = await finishGithub(await startGithub());
		expect(res.status).toBe(302);
		expect(res.headers.get("location")).toBe("/en/account");
		expect(fake.users.size).toBe(1);
		expect([...fake.accounts.values()]).toEqual([
			expect.objectContaining({
				userId,
				providerId: "github",
				accountId: "4242",
			}),
		]);
		const session = await auth.api.getSession({
			headers: new Headers({ cookie: sessionCookie(res) }),
		});
		expect(session?.user.id).toBe(userId);
	});

	it("an unverified provider email does not link", async () => {
		await verifiedUser();
		githubEmailVerified = false;
		const res = await finishGithub(await startGithub());
		expect(res.headers.get("location") ?? "").toContain("error=");
		expect(fake.accounts.size).toBe(0);
		expect(sessionCookie(res)).toBe("");
	});

	it("a provider sign-in for a 2FA user asks for the code", async () => {
		await verifiedUser();
		await finishGithub(await startGithub());
		const [user] = fake.users.values();
		user.twoFactorEnabled = true;
		const res = await finishGithub(await startGithub());
		expect(res.headers.get("location")).toBe(
			"/en/login/2fa?next=%2Fen%2Faccount",
		);
		const session = res.headers
			.getSetCookie()
			.map((c) => c.split(";")[0])
			.filter((c) => c.startsWith("better-auth.session_token="));
		expect(session.at(-1)).toBe("better-auth.session_token=");
	});

	it("a demo user cannot link a provider", async () => {
		const mine = sessionCookie(await demoSignIn());
		const res = await post(
			"/link-social",
			{ cookie: mine },
			{ provider: "github", callbackURL: "/en/account" },
		);
		expect(res.status).toBe(403);
	});

	it("lists linked providers and unlinks the last one", async () => {
		await verifiedUser();
		const signedIn = await finishGithub(await startGithub());
		const cookie = sessionCookie(signedIn);
		const headers = new Headers({ cookie });
		const accounts = await auth.api.listUserAccounts({ headers });
		expect(accounts.map((a) => a.providerId)).toEqual(["github"]);
		await auth.api.unlinkAccount({
			body: { accountId: accounts[0].id },
			headers,
		});
		expect(fake.accounts.size).toBe(0);
	});
});

// RFC 6238 TOTP from the otpauth URI's base32 secret: the test plays the
// authenticator app.
function base32Decode(input: string) {
	const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
	let bits = "";
	for (const ch of input.replace(/=+$/, "").toUpperCase())
		bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
	const bytes = [];
	for (let i = 0; i + 8 <= bits.length; i += 8)
		bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
	return Buffer.from(bytes);
}

function totp(uri: string, at = Date.now()) {
	const secret = base32Decode(new URL(uri).searchParams.get("secret") ?? "");
	const counter = Buffer.alloc(8);
	counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
	const mac = createHmac("sha1", secret).update(counter).digest();
	const offset = mac[mac.length - 1] & 0xf;
	const code = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
	return String(code).padStart(6, "0");
}

const cookiesOf = (res: Response) =>
	res.headers.getSetCookie().map((c) => c.split(";")[0]);

describe("two-factor sign-in challenge", () => {
	const signInByLink = async (callbackURL = "/en/account") => {
		await signIn({ email: "a@b.lt", callbackURL });
		return auth.handler(new Request(sentUrl()));
	};

	// Enables TOTP for a@b.lt and returns its otpauth URI and backup codes.
	const enableTwoFactor = async () => {
		const cookie = sessionCookie(await signInByLink());
		const enabled = await post("/two-factor/enable", { cookie });
		const { totpURI, backupCodes } = (await enabled.json()) as {
			totpURI: string;
			backupCodes: string[];
		};
		const confirmed = await post(
			"/two-factor/verify-totp",
			{ cookie },
			{ code: totp(totpURI) },
		);
		expect(confirmed.status).toBe(200);
		const [user] = fake.users.values();
		expect(user.twoFactorEnabled).toBe(true);
		await post("/sign-out", { cookie: sessionCookie(confirmed) || cookie });
		return { totpURI, backupCodes, cookie: sessionCookie(confirmed) };
	};

	const twoFactorCookie = (res: Response) =>
		cookiesOf(res).find((c) => c.startsWith("better-auth.two_factor=")) ?? "";

	it("a magic link for a 2FA user leaves no session and asks for the code", async () => {
		await enableTwoFactor();
		const before = fake.sessions.size;
		const res = await signInByLink("/en/account/keys");
		expect(res.status).toBe(302);
		expect(res.headers.get("location")).toBe(
			"/en/login/2fa?next=%2Fen%2Faccount%2Fkeys",
		);
		expect(fake.sessions.size).toBe(before);
		expect(twoFactorCookie(res)).not.toBe("");
		const sessionCookies = cookiesOf(res).filter((c) =>
			c.startsWith("better-auth.session_token="),
		);
		expect(sessionCookies.at(-1)).toBe("better-auth.session_token=");
	});

	it("a valid code signs in and moves the guest cart", async () => {
		const { totpURI } = await enableTwoFactor();
		const challenge = twoFactorCookie(await signInByLink());
		const guest = encodeURIComponent(
			JSON.stringify([{ slug: "a", vendor: "s", qty: 3 }]),
		);
		const res = await post(
			"/two-factor/verify-totp",
			{ cookie: `${challenge}; cv_cart=${guest}` },
			{ code: totp(totpURI) },
		);
		expect(res.status).toBe(200);
		const session = await auth.api.getSession({
			headers: new Headers({ cookie: sessionCookie(res) }),
		});
		expect(session?.user.email).toBe("a@b.lt");
		// Written for the session this sign-in just created.
		expect(carts.byToken.get(session?.session.token ?? "")).toEqual([
			{ productSlug: "a", vendor: "s", qty: 3 },
		]);
	});

	it("five wrong codes end the challenge, even for a right code after", async () => {
		const { totpURI } = await enableTwoFactor();
		const challenge = twoFactorCookie(await signInByLink());
		for (let i = 0; i < 5; i++) {
			const res = await post(
				"/two-factor/verify-totp",
				{ cookie: challenge },
				{ code: "000000" === totp(totpURI) ? "111111" : "000000" },
			);
			expect(res.status).toBe(401);
		}
		const late = await post(
			"/two-factor/verify-totp",
			{ cookie: challenge },
			{ code: totp(totpURI) },
		);
		expect(late.status).toBeGreaterThanOrEqual(400);
		expect(sessionCookie(late)).toBe("");
	});

	it("a backup code works once", async () => {
		const { backupCodes } = await enableTwoFactor();
		const first = await post(
			"/two-factor/verify-backup-code",
			{ cookie: twoFactorCookie(await signInByLink()) },
			{ code: backupCodes[0] },
		);
		expect(first.status).toBe(200);
		expect(sessionCookie(first)).not.toBe("");
		const again = await post(
			"/two-factor/verify-backup-code",
			{ cookie: twoFactorCookie(await signInByLink()) },
			{ code: backupCodes[0] },
		);
		expect(again.status).toBe(401);
	});

	it("after turning 2FA off a magic link signs straight in", async () => {
		const { totpURI } = await enableTwoFactor();
		const challenge = twoFactorCookie(await signInByLink());
		const signedIn = await post(
			"/two-factor/verify-totp",
			{ cookie: challenge },
			{ code: totp(totpURI) },
		);
		const off = await post("/two-factor/disable", {
			cookie: sessionCookie(signedIn),
		});
		expect(off.status).toBe(200);
		const res = await signInByLink();
		expect(res.headers.get("location")).toBe(`${BASE}/en/account`);
		expect(sessionCookie(res)).not.toBe("");
	});

	it("demo sign-in never challenges", async () => {
		const res = await demoSignIn();
		expect(res.status).toBe(200);
		expect(sessionCookie(res)).not.toBe("");
		expect(twoFactorCookie(res)).toBe("");
	});
});
