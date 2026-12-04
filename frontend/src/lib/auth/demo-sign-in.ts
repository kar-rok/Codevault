import "server-only";
import type { BetterAuthPlugin } from "better-auth";
import {
	APIError,
	createAuthEndpoint,
	createAuthMiddleware,
} from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { DEMO_EMAIL, DEMO_NAME, isDemoEmail } from "./demo-account";

export const DEMO_SIGN_IN_PATH = "/sign-in/demo";

// Endpoints that would sign other visitors out of the shared account, or
// change what every one of them sees.
const SHARED_ACCOUNT_GUARDED = new Set([
	"/revoke-session",
	"/revoke-sessions",
	"/revoke-other-sessions",
	"/update-user",
	"/change-email",
	"/delete-user",
	"/change-password",
	"/update-session",
]);

// Looks the session up itself: getSessionFromCtx swallows store errors, which
// would let the endpoint run for a demo visitor. Here an error refuses.
const refuseForDemoAccount = createAuthMiddleware(async (ctx) => {
	const token = await ctx.getSignedCookie(
		ctx.context.authCookies.sessionToken.name,
		ctx.context.secret,
	);
	if (!token) return;
	const found = await ctx.context.internalAdapter.findSession(token);
	if (found && isDemoEmail(found.user.email))
		throw new APIError("FORBIDDEN", {
			message: "Not available on the shared demo account",
		});
});

// POST /sign-in/demo takes no input and signs in as the demo account.
export function demoSignIn() {
	return {
		id: "demo-sign-in",
		endpoints: {
			signInDemo: createAuthEndpoint(
				DEMO_SIGN_IN_PATH,
				{ method: "POST", requireHeaders: true },
				async (ctx) => {
					const users = ctx.context.internalAdapter;
					const find = async () =>
						(await users.findUserByEmail(DEMO_EMAIL))?.user;
					// Two first-ever demo sign-ins can race on the unique email;
					// the loser reads the row the winner wrote.
					const user =
						(await find()) ??
						(await users
							.createUser(
								{ email: DEMO_EMAIL, name: DEMO_NAME, emailVerified: true },
								{ method: "demo" },
							)
							.catch(find));
					if (!user) throw new APIError("INTERNAL_SERVER_ERROR");
					// Every visitor sees the shared login history, so no IP or
					// user agent is kept; the session lasts a day.
					const session = await users.createSession(user.id, true, {
						ipAddress: "",
						userAgent: "",
					});
					if (!session) throw new APIError("INTERNAL_SERVER_ERROR");
					await setSessionCookie(ctx, { session, user }, true);
					return ctx.json({ status: true });
				},
			),
		},
		hooks: {
			before: [
				{
					matcher: (ctx) => SHARED_ACCOUNT_GUARDED.has(ctx.path ?? ""),
					handler: refuseForDemoAccount,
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
