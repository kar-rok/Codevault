// @vitest-environment node
import { describe, expect, it } from "vitest";
import { backendConfig } from "./config";

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;

describe("backendConfig", () => {
	it("defaults in dev", () => {
		expect(backendConfig(env({ NODE_ENV: "development" }))).toEqual({
			baseUrl: "http://localhost:50051",
			headers: {},
		});
	});

	it("requires url and key in production", () => {
		expect(() =>
			backendConfig(env({ NODE_ENV: "production", BACKEND_CLIENT_KEY: "k" })),
		).toThrow("must be set in production");
		expect(() =>
			backendConfig(
				env({ NODE_ENV: "production", BACKEND_GRPC_URL: "https://a.b" }),
			),
		).toThrow("must be set in production");
	});

	it("builds all headers", () => {
		expect(
			backendConfig(
				env({
					NODE_ENV: "production",
					BACKEND_GRPC_URL: "https://a.b",
					BACKEND_CLIENT_ID: "frontend",
					BACKEND_CLIENT_KEY: "k",
					BACKEND_USER_AGENT: "UA",
					BACKEND_WAF_HEADER: "x-codevault-edge:abc",
				}),
			),
		).toEqual({
			baseUrl: "https://a.b",
			headers: {
				"x-client-id": "frontend",
				"x-client-key": "k",
				"user-agent": "UA",
				"x-codevault-edge": "abc",
			},
		});
	});

	it("defaults client id", () => {
		const { headers } = backendConfig(env({ BACKEND_CLIENT_KEY: "k" }));
		expect(headers["x-client-id"]).toBe("frontend");
	});

	it("rejects malformed waf header without leaking the value", () => {
		for (const bad of ["secretvalue", ":v", "n:", "n:  "]) {
			let msg = "";
			try {
				backendConfig(env({ BACKEND_WAF_HEADER: bad }));
			} catch (e) {
				msg = (e as Error).message;
			}
			expect(msg).toBe("BACKEND_WAF_HEADER must be name:value");
		}
	});

	it("lowercases waf name and splits on first colon", () => {
		const { headers } = backendConfig(env({ BACKEND_WAF_HEADER: "X-H:a:b" }));
		expect(headers["x-h"]).toBe("a:b");
	});

	it("sends a custom client id", () => {
		const { headers } = backendConfig(
			env({ BACKEND_CLIENT_KEY: "k", BACKEND_CLIENT_ID: "web2" }),
		);
		expect(headers["x-client-id"]).toBe("web2");
	});
});
