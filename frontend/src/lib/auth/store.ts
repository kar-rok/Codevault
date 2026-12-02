import { createHash, randomBytes } from "node:crypto";

// Mock auth store. TODO(auth): replace with Better Auth (magic link plugin + DB sessions).

export type SessionUser = { username: string; email: string };

export const SESSION_COOKIE = "cv_session";
const TOKEN_TTL_MS = 5 * 60_000;

type PendingLink = { email: string; next: string; expires: number };
type Store = {
	links: Map<string, PendingLink>;
	sessions: Map<string, SessionUser>;
};

// On globalThis so dev's separate module graphs (route handlers, pages) share one store.
const g = globalThis as { __cvAuth?: Store };
const store = (): Store => {
	g.__cvAuth ??= { links: new Map(), sessions: new Map() };
	return g.__cvAuth;
};

const hash = (token: string) =>
	createHash("sha256").update(token).digest("hex");

export function requestMagicLink(email: string, next: string, origin: string) {
	const token = randomBytes(32).toString("base64url");
	store().links.set(hash(token), {
		email: email.trim().toLowerCase(),
		next,
		expires: Date.now() + TOKEN_TTL_MS,
	});
	const url = `${origin}/api/auth/verify?token=${token}`;
	// TODO(auth): send via Resend instead of logging.
	console.info(`[auth] magic link for ${email.trim()}: ${url}`);
	return url;
}

export function consumeMagicLink(token: string, now = Date.now()) {
	const key = hash(token);
	const link = store().links.get(key);
	if (!link) return null;
	store().links.delete(key);
	if (now > link.expires) return null;
	const sessionId = randomBytes(32).toString("base64url");
	store().sessions.set(sessionId, { username: "test_user", email: link.email });
	return { sessionId, next: link.next };
}

export function lookupSession(id: string | undefined): SessionUser | null {
	return (id && store().sessions.get(id)) || null;
}

export function dropSession(id: string | undefined) {
	if (id) store().sessions.delete(id);
}

export function resetAuthStore() {
	g.__cvAuth = undefined;
}
