// Cloudflare's always-pass Turnstile test keys: dev works without an account.
const DEV_TURNSTILE_SITE_KEY = "1x00000000000000000000AA";
const DEV_TURNSTILE_SECRET_KEY = "1x0000000000000000000000000000000AA";

// Every Cloudflare test key (always pass, always fail, forced challenge):
// they only yield dummy tokens, so in production they would disable the check.
const TURNSTILE_TEST_KEY = /^[123]x0+[A-F]{2}$/;
const TURNSTILE_KEYS = ["TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY"] as const;

const REQUIRED_IN_PRODUCTION = [
	"BETTER_AUTH_SECRET",
	"BETTER_AUTH_URL",
	"TURNSTILE_SECRET_KEY",
	"TURNSTILE_SITE_KEY",
	"RESEND_API_KEY",
	"EMAIL_FROM",
] as const;

export type OAuthKeys = { clientId: string; clientSecret: string };
export type OAuthProvider = "github" | "google";

export type AuthEnv = {
	production: boolean;
	secret: string;
	baseURL: string;
	turnstileSiteKey: string;
	turnstileSecretKey: string;
	resendApiKey?: string;
	emailFrom: string;
	github?: OAuthKeys;
	google?: OAuthKeys;
};

export function authEnv(env: NodeJS.ProcessEnv): AuthEnv {
	const production = env.NODE_ENV === "production";
	if (production) requireProductionEnv(env);
	return {
		production,
		secret: env.BETTER_AUTH_SECRET || "dev-only-better-auth-secret-change-me",
		baseURL: env.BETTER_AUTH_URL || "http://localhost:3000",
		turnstileSiteKey: env.TURNSTILE_SITE_KEY || DEV_TURNSTILE_SITE_KEY,
		turnstileSecretKey: env.TURNSTILE_SECRET_KEY || DEV_TURNSTILE_SECRET_KEY,
		resendApiKey: env.RESEND_API_KEY || undefined,
		emailFrom: env.EMAIL_FROM || "Codevault <onboarding@resend.dev>",
		github: oauthKeys(env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET),
		google: oauthKeys(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET),
	};
}

// A provider is on only with both keys, so a missing pair hides its button
// instead of failing startup.
function oauthKeys(
	clientId: string | undefined,
	clientSecret: string | undefined,
): OAuthKeys | undefined {
	return clientId && clientSecret ? { clientId, clientSecret } : undefined;
}

export function enabledProviders(env: AuthEnv): OAuthProvider[] {
	return (["github", "google"] as const).filter((p) => env[p]);
}

function requireProductionEnv(env: NodeJS.ProcessEnv) {
	for (const name of REQUIRED_IN_PRODUCTION) {
		if (!env[name]) throw new Error(`${name} must be set in production`);
	}
	for (const name of TURNSTILE_KEYS) {
		if (TURNSTILE_TEST_KEY.test(env[name] ?? ""))
			throw new Error(`${name} is a Cloudflare test key; set a real one`);
	}
}
