import "server-only";
import type { Interceptor } from "@connectrpc/connect";
import { sessionHeaders } from "./session-headers";

const SESSION_HEADER_NAMES = new Set(["x-session-token", "x-client-ip"]);

export function clientHeadersInterceptor(
	headers: Record<string, string>,
): Interceptor {
	return (next) => (req) => {
		for (const [k, v] of Object.entries(headers)) req.header.set(k, v);
		return next(req);
	};
}

// A header the call sets itself wins: right after a sign-in the new session
// is not on the request yet, so the caller passes its token explicitly.
export const sessionHeadersInterceptor: Interceptor = (next) => async (req) => {
	for (const [k, v] of Object.entries(await sessionHeaders())) {
		if (SESSION_HEADER_NAMES.has(k) && !req.header.has(k)) req.header.set(k, v);
	}
	return next(req);
};

// The auth store backs session lookup itself, so it must never carry a
// session token: the backend would resolve it through the auth store again.
export function authStoreInterceptors(
	headers: Record<string, string>,
): Interceptor[] {
	return [clientHeadersInterceptor(headers)];
}

export function sessionInterceptors(
	headers: Record<string, string>,
): Interceptor[] {
	return [clientHeadersInterceptor(headers), sessionHeadersInterceptor];
}
