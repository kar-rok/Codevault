import "server-only";
import { randomBytes } from "node:crypto";
import type { Client } from "@connectrpc/connect";
import type { BetterAuthPlugin } from "better-auth";
import {
	APIError,
	createAuthEndpoint,
	createAuthMiddleware,
} from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import type { AuthStoreService } from "@/gen/codevault/auth/v1/auth_store_service_pb";
import { DEMO_DOMAIN, DEMO_NAME, DEMO_TTL_SECONDS } from "./demo-account";

type AuthStore = Client<typeof AuthStoreService>;

export const DEMO_SIGN_IN_PATH = "/sign-in/demo";

// A demo user is a throwaway sandbox: it can change its own data, but never
// gain an identity a real sign-in could reach, nor delete itself (sign-out
// and the backend cleanup do that).
const DEMO_FORBIDDEN = new Set([
	"/change-email",
	"/link-social",
	"/delete-user",
	"/change-password",
]);

type SessionWithUser = { user: { id: string; demoExpiresAt?: unknown } };

const isDemoUser = (found: SessionWithUser | null) =>
	Boolean(found?.user.demoExpiresAt);

type Ctx = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

// Looks the session up itself: getSessionFromCtx swallows store errors, which
// would let the endpoint run for a demo visitor. Here an error refuses.
async function findCurrentSession(ctx: Ctx) {
	const token = await ctx.getSignedCookie(
		ctx.context.authCookies.sessionToken.name,
		ctx.context.secret,
	);
	if (!token) return null;
	return (await ctx.context.internalAdapter.findSession(
		token,
	)) as SessionWithUser | null;
}

const refuseForDemoUser = createAuthMiddleware(async (ctx) => {
	if (isDemoUser(await findCurrentSession(ctx)))
		throw new APIError("FORBIDDEN", {
			message: "Not available on the demo account",
		});
});

function demoEmail() {
	return `demo-${randomBytes(8).toString("hex")}@${DEMO_DOMAIN}`;
}

// POST /sign-in/demo takes no input and signs in as a fresh demo user that
// expires with its one-day session.
export function demoSignIn(client: AuthStore) {
	// Signing out ends the sandbox at once. A failed delete still signs out;
	// the cleanup job removes the user when it expires.
	const deleteDemoUserOnSignOut = createAuthMiddleware(async (ctx) => {
		try {
			const found = await findCurrentSession(ctx);
			if (isDemoUser(found) && found)
				await client.deleteDemoUser({ userId: found.user.id });
		} catch (err) {
			console.error(
				"[auth] demo user delete failed:",
				err instanceof Error ? err.message : "unknown error",
			);
		}
	});

	return {
		id: "demo-sign-in",
		endpoints: {
			signInDemo: createAuthEndpoint(
				DEMO_SIGN_IN_PATH,
				{ method: "POST", requireHeaders: true },
				async (ctx) => {
					const users = ctx.context.internalAdapter;
					const user = await users.createUser(
						{
							email: demoEmail(),
							name: DEMO_NAME,
							emailVerified: true,
							demoExpiresAt: new Date(Date.now() + DEMO_TTL_SECONDS * 1000),
						},
						{ method: "demo" },
					);
					if (!user) throw new APIError("INTERNAL_SERVER_ERROR");
					await client.provisionDemoUser({ userId: user.id });
					// dontRememberMe: the session lasts a day, like the user.
					const session = await users.createSession(user.id, true);
					if (!session) throw new APIError("INTERNAL_SERVER_ERROR");
					await setSessionCookie(ctx, { session, user }, true);
					return ctx.json({ status: true });
				},
			),
		},
		hooks: {
			before: [
				{
					matcher: (ctx) => DEMO_FORBIDDEN.has(ctx.path ?? ""),
					handler: refuseForDemoUser,
				},
				{
					matcher: (ctx) => ctx.path === "/sign-out",
					handler: deleteDemoUserOnSignOut,
				},
			],
		},
		rateLimit: [
			{
				pathMatcher: (path) => path === DEMO_SIGN_IN_PATH,
				window: 60,
				max: 3,
			},
		],
	} satisfies BetterAuthPlugin;
}
