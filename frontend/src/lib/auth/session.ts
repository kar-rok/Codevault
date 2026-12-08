import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { getAuth } from "./auth";
import { DEMO_EMAIL } from "./demo-account";

export type SessionUser = {
	id: string;
	email: string;
	name: string;
	/** Avatar URL, null when the user has none. */
	image: string | null;
	demo: boolean;
};

// One Better Auth lookup per request, shared by getSession and sessionToken.
// headers() comes first: at build time it marks the route dynamic before
// getAuth() asks for production env the build does not have.
export const currentSession = cache(async () => {
	const requestHeaders = await headers();
	return getAuth().api.getSession({ headers: requestHeaders });
});

export async function getSession(): Promise<SessionUser | null> {
	const session = await currentSession();
	if (!session) return null;
	const { id, email, name, image } = session.user;
	const demo = Boolean(session.user.demoExpiresAt);
	return {
		id,
		email: demo ? DEMO_EMAIL : email,
		name: name || email,
		image: image || null,
		demo,
	};
}

// The raw token: the adapter maps the store's hash back to the cookie token.
export async function sessionToken(): Promise<string | null> {
	return (await currentSession())?.session.token ?? null;
}
