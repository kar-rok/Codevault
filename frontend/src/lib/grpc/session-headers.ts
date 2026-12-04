import "server-only";
import { isIP } from "node:net";
import { headers } from "next/headers";
import { cache } from "react";
import { sessionToken } from "@/lib/auth/session";

const CLIENT_IP_HEADER = "x-real-ip";

// Outside a request (build, scripts) there is no session to forward.
async function requestHeaders(): Promise<Headers | null> {
	try {
		return await headers();
	} catch {
		return null;
	}
}

export const sessionHeaders = cache(
	async (): Promise<Record<string, string>> => {
		const incoming = await requestHeaders();
		if (!incoming) return {};
		const out: Record<string, string> = {};
		const token = await sessionToken();
		if (token) out["x-session-token"] = token;
		const ip = incoming.get(CLIENT_IP_HEADER)?.trim();
		if (ip && isIP(ip)) out["x-client-ip"] = ip;
		return out;
	},
);
