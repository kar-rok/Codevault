import "server-only";
import type { Client } from "@connectrpc/connect";
import { type BetterAuthPlugin, betterAuth } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { captcha } from "better-auth/plugins/captcha";
import { magicLink } from "better-auth/plugins/magic-link";
import { twoFactor } from "better-auth/plugins/two-factor";
import { after } from "next/server";
import type { AuthStoreService } from "@/gen/codevault/auth/v1/auth_store_service_pb";
import { mergeGuestCart } from "@/lib/cart/backend";
import { CART_COOKIE } from "@/lib/cart/line";
import { authStoreClient } from "@/lib/grpc/client";
import { grpcAdapter } from "./adapter";
import { type AuthEnv, authEnv } from "./auth-env";
import { demoUserFields, isDemoEmail } from "./demo-account";
import { DEMO_SIGN_IN_PATH, demoSignIn } from "./demo-sign-in";
import { sendMagicLinkEmail } from "./email";
import { twoFactorChallenge } from "./two-factor-challenge";

type AuthStore = Client<typeof AuthStoreService>;
export type Schedule = (task: () => Promise<void>) => void;

export const MAGIC_LINK_TTL_SECONDS = 300;
// Vercel sets and overwrites x-real-ip, and the frontend only runs behind
// Vercel (no direct origin), so the header is trusted.
const CLIENT_IP_HEADER = "x-real-ip";

// Outside a request (tests, scripts) `after` throws: run fire-and-forget.
export const runInBackground: Schedule = (task) => {
	try {
		after(task);
	} catch {
		void task();
	}
};

export function createAuth(
	client: AuthStore,
	env: AuthEnv,
	schedule: Schedule = runInBackground,
) {
	// TOTP only. Passwordless: our users have no password to confirm with,
	// so a signed-in session is enough to enable or disable it.
	const twoFactorPlugin = twoFactor({
		issuer: "Codevault",
		allowPasswordless: true,
	});
	return betterAuth({
		baseURL: env.baseURL,
		secret: env.secret,
		trustedOrigins: [env.baseURL],
		database: grpcAdapter(client),
		user: { additionalFields: demoUserFields },
		socialProviders: {
			...(env.github && { github: env.github }),
			...(env.google && { google: env.google }),
		},
		// The default rule links a provider only when it reports the email as
		// verified. Unlinking every provider is safe: magic-link users have no
		// account row and their email link always works.
		account: { accountLinking: { allowUnlinkingAll: true } },
		session: { cookieCache: { enabled: false } },
		advanced: { ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] } },
		plugins: [
			magicLink({
				expiresIn: MAGIC_LINK_TTL_SECONDS,
				// Store only a hash, so a database read cannot replay a pending link.
				storeToken: "hashed",
				// Answer at once: rate-limit, lookup and send run after the response,
				// so timing cannot tell known, new or throttled addresses apart.
				sendMagicLink: ({ email, url, metadata }, ctx) => {
					// Demo addresses are never mailable: the shared one has no
					// domain and the per-visitor ones end in .invalid.
					if (isDemoEmail(email)) return;
					const ip = ctx?.request?.headers.get(CLIENT_IP_HEADER) ?? undefined;
					const lang = String(metadata?.lang ?? "en");
					schedule(async () => {
						try {
							if (!(await emailAllowed(client, email, ip))) return;
							const newUser =
								!(await ctx?.context.internalAdapter.findUserByEmail(email));
							await sendMagicLinkEmail({ to: email, url, lang, newUser }, env);
						} catch (err) {
							console.error(
								"[auth] magic link send failed:",
								err instanceof Error ? err.message : "unknown error",
							);
						}
					});
				},
			}),
			captcha({
				provider: "cloudflare-turnstile",
				secretKey: env.turnstileSecretKey,
				endpoints: [
					"/sign-in/magic-link",
					"/sign-in/social",
					DEMO_SIGN_IN_PATH,
				],
			}),
			demoSignIn(client),
			twoFactorPlugin,
			// Order matters: the challenge drops the new session before the cart
			// hook looks for one, so a challenged sign-in merges only after the
			// code is accepted.
			twoFactorChallenge(twoFactorPlugin),
			guestCartMerge(),
			nextCookies(),
		],
	});
}

const SIGN_IN_PATHS = new Set([
	"/magic-link/verify",
	"/callback/:id",
	"/two-factor/verify-totp",
	"/two-factor/verify-backup-code",
	DEMO_SIGN_IN_PATH,
]);

// The guest cart moves into the account cart once a sign-in succeeds.
function guestCartMerge() {
	const isSignIn = (ctx: { path?: string }) =>
		SIGN_IN_PATHS.has(ctx.path ?? "");
	return {
		id: "guest-cart-merge",
		hooks: {
			after: [
				{
					matcher: isSignIn,
					handler: createAuthMiddleware(async (ctx) => {
						const token = ctx.context.newSession?.session.token;
						const guest = ctx.getCookie(CART_COOKIE);
						if (!token || !guest) return;
						try {
							await mergeGuestCart(guest, token);
						} catch (err) {
							// Keep the cookie: the lines come back as a guest cart.
							console.error(
								"[auth] guest cart merge failed:",
								err instanceof Error ? err.message : "unknown error",
							);
							return;
						}
						ctx.setCookie(CART_COOKIE, "", { path: "/", maxAge: 0 });
					}),
				},
			],
		},
	} satisfies BetterAuthPlugin;
}

// Rate-limited or unknown: the caller still answers {status:true}, so the
// response never tells whether an address exists or was throttled.
async function emailAllowed(
	client: AuthStore,
	email: string,
	ip: string | undefined,
) {
	try {
		const { allowed } = await client.checkEmailRateLimit(
			{ email },
			{ headers: ip ? { "x-client-ip": ip } : {} },
		);
		return allowed;
	} catch (err) {
		console.error(
			"[auth] email rate limit check failed:",
			err instanceof Error ? err.message : "unknown error",
		);
		return false;
	}
}

let instance: ReturnType<typeof createAuth> | undefined;

// Lazy so `next build` does not demand production secrets at import time.
export function getAuth() {
	instance ??= createAuth(authStoreClient(), authEnv(process.env));
	return instance;
}
