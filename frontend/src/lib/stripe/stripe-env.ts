// Test mode only: a live key would move real money.
const LIVE_KEY = /^(sk|pk|rk)_live_/;

const NAMES = [
	"STRIPE_SECRET_KEY",
	"STRIPE_PUBLISHABLE_KEY",
	"STRIPE_WEBHOOK_SECRET",
] as const;

export type StripeEnv = {
	secretKey: string;
	/** Passed to the browser as a prop, so one build works everywhere. */
	publishableKey: string;
	/** Empty in dev when only payments, not the webhook, are set up. */
	webhookSecret: string;
	/** stripe-mock (STRIPE_API_BASE) for tests; never in production. */
	api?: { host: string; port: number; protocol: "http" | "https" };
};

// null outside production without keys: the card method falls back to the mock card.
export function stripeEnv(env: NodeJS.ProcessEnv): StripeEnv | null {
	const production = env.NODE_ENV === "production";
	for (const name of NAMES) {
		const value = env[name] ?? "";
		if (production && !value)
			throw new Error(`${name} must be set in production`);
		if (LIVE_KEY.test(value))
			throw new Error(
				`${name} is a live key; only Stripe test mode is allowed`,
			);
	}
	const secretKey = env.STRIPE_SECRET_KEY ?? "";
	const publishableKey = env.STRIPE_PUBLISHABLE_KEY ?? "";
	if (!secretKey || !publishableKey) return null;
	const api = production ? undefined : apiBase(env.STRIPE_API_BASE);
	return {
		secretKey,
		publishableKey,
		webhookSecret: env.STRIPE_WEBHOOK_SECRET ?? "",
		...(api && { api }),
	};
}

function apiBase(raw: string | undefined): StripeEnv["api"] {
	if (!raw) return undefined;
	const url = new URL(raw);
	const protocol = url.protocol === "http:" ? "http" : "https";
	return {
		host: url.hostname,
		port: Number(url.port) || (protocol === "http" ? 80 : 443),
		protocol,
	};
}
