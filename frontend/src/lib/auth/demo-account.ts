// Typing the demo address on the login form signs in at once, with no email.
// Each such sign-in gets its own temporary user under DEMO_DOMAIN, which the
// UI still shows as DEMO_EMAIL.
export const DEMO_EMAIL = "test@codevault";
export const DEMO_NAME = "Test user";
export const DEMO_DOMAIN = "demo.codevault.invalid";
export const DEMO_TTL_SECONDS = 24 * 60 * 60;

export const isDemoEmail = (email: string) => {
	const normalized = email.trim().toLowerCase();
	return normalized === DEMO_EMAIL || normalized.endsWith(`@${DEMO_DOMAIN}`);
};

// Better Auth user field for the demo expiry; never settable from a request.
export const demoUserFields = {
	demoExpiresAt: { type: "date", required: false, input: false },
} as const;
