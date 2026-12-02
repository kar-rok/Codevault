const DEFAULT_BACKEND_URL = "http://localhost:50051";
const DEFAULT_CLIENT_ID = "frontend";

export type BackendConfig = {
	baseUrl: string;
	headers: Record<string, string>;
};

export function backendConfig(env: NodeJS.ProcessEnv): BackendConfig {
	const url = env.BACKEND_GRPC_URL;
	const key = env.BACKEND_CLIENT_KEY;
	if (env.NODE_ENV === "production" && (!url || !key)) {
		throw new Error(
			"BACKEND_GRPC_URL and BACKEND_CLIENT_KEY must be set in production",
		);
	}

	const headers: Record<string, string> = {};
	if (key) {
		headers["x-client-id"] = env.BACKEND_CLIENT_ID || DEFAULT_CLIENT_ID;
		headers["x-client-key"] = key;
	}
	if (env.BACKEND_USER_AGENT) {
		headers["user-agent"] = env.BACKEND_USER_AGENT;
	}
	const waf = env.BACKEND_WAF_HEADER;
	if (waf) {
		const i = waf.indexOf(":");
		const name = i > 0 ? waf.slice(0, i).trim().toLowerCase() : "";
		const value = i > 0 ? waf.slice(i + 1).trim() : "";
		if (!name || !value) {
			throw new Error("BACKEND_WAF_HEADER must be name:value");
		}
		headers[name] = value;
	}

	return { baseUrl: url || DEFAULT_BACKEND_URL, headers };
}
