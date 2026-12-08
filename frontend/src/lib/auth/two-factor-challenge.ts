import "server-only";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import type { twoFactor } from "better-auth/plugins/two-factor";
import { hasLocale } from "@/i18n/dictionaries";
import { safeNext } from "./next-path";

type TwoFactorPlugin = ReturnType<typeof twoFactor>;

// Better Auth's two-factor plugin only challenges password sign-ins. These
// are the sign-ins we offer; each creates a session the challenge must undo.
export const CHALLENGED_PATHS = new Set([
	"/magic-link/verify",
	"/callback/:id",
]);

const challenged = (ctx: { path?: string }) =>
	CHALLENGED_PATHS.has(ctx.path ?? "");

// Where a challenged sign-in goes: the code page, carrying the page the
// sign-in was headed to (same site, same locale only).
export function challengeURL(location: string | null, baseURL: string) {
	let path = "";
	try {
		const url = new URL(location ?? "", baseURL);
		if (url.origin === new URL(baseURL).origin)
			path = `${url.pathname}${url.search}`;
	} catch {}
	const segment = path.split("/")[1] ?? "";
	const lang = hasLocale(segment) ? segment : "en";
	const next = safeNext(lang, path);
	return `/${lang}/login/2fa?next=${encodeURIComponent(next)}`;
}

// The plugin's own after-hook does the challenge: it deletes the new session
// and its cookie, stores the pending 2fa verification and sets the signed
// two_factor cookie, then answers { twoFactorRedirect: true }. Reusing it
// keeps the cookie format and attempt limits the plugin's verify endpoints
// expect. Our second hook turns that JSON answer into a redirect to the code
// page, since magic links and OAuth callbacks are browser navigations.
export function twoFactorChallenge(plugin: TwoFactorPlugin) {
	const [applyChallenge] = plugin.hooks.after;
	const redirectToCodePage = createAuthMiddleware(async (ctx) => {
		const returned = ctx.context.returned as { twoFactorRedirect?: boolean };
		if (!returned?.twoFactorRedirect) return;
		const location = ctx.context.responseHeaders?.get("location") ?? null;
		const origin = new URL(ctx.context.baseURL).origin;
		throw ctx.redirect(challengeURL(location, origin));
	});
	return {
		id: "two-factor-challenge",
		hooks: {
			// A provider ID token signs in straight from /sign-in/social, with no
			// callback for the challenge to catch. We never use that flow.
			before: [
				{
					matcher: (ctx) => ctx.path === "/sign-in/social",
					handler: createAuthMiddleware(async (ctx) => {
						if ((ctx.body as { idToken?: unknown } | undefined)?.idToken)
							throw new APIError("BAD_REQUEST", {
								message: "ID token sign-in is not supported",
							});
					}),
				},
			],
			after: [
				{ matcher: challenged, handler: applyChallenge.handler },
				{ matcher: challenged, handler: redirectToCodePage },
			],
		},
	} satisfies BetterAuthPlugin;
}
