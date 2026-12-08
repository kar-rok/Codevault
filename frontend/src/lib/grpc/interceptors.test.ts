// @vitest-environment node
import type { Interceptor, UnaryRequest } from "@connectrpc/connect";
import { describe, expect, it, vi } from "vitest";
import { authStoreInterceptors, sessionInterceptors } from "./interceptors";

vi.mock("./session-headers", () => ({
	sessionHeaders: async () => ({
		"x-session-token": "raw-token",
		"x-client-ip": "203.0.113.7",
		"x-client-key": "spoofed",
	}),
}));

const clientHeaders = { "x-client-id": "frontend", "x-client-key": "secret" };

async function sentHeaders(
	interceptors: Interceptor[],
	header = new Headers(),
): Promise<Headers> {
	const req = { header } as unknown as UnaryRequest;
	let sent = new Headers();
	const terminal = async (r: UnaryRequest) => {
		sent = r.header;
		return {} as never;
	};
	const chain = interceptors.reduceRight<typeof terminal>(
		(next, interceptor) => interceptor(next as never) as never,
		terminal,
	);
	await chain(req);
	return sent;
}

describe("authStoreInterceptors", () => {
	it("sends only client headers, never a session token", async () => {
		const headers = await sentHeaders(authStoreInterceptors(clientHeaders));
		expect(headers.get("x-client-key")).toBe("secret");
		expect(headers.has("x-session-token")).toBe(false);
		expect(headers.has("x-client-ip")).toBe(false);
	});
});

describe("sessionInterceptors", () => {
	it("adds session headers without overriding client headers", async () => {
		const headers = await sentHeaders(sessionInterceptors(clientHeaders));
		expect(headers.get("x-session-token")).toBe("raw-token");
		expect(headers.get("x-client-ip")).toBe("203.0.113.7");
		expect(headers.get("x-client-key")).toBe("secret");
	});

	it("keeps a session token the call sets itself", async () => {
		const headers = await sentHeaders(
			sessionInterceptors(clientHeaders),
			new Headers({ "x-session-token": "fresh-sign-in" }),
		);
		expect(headers.get("x-session-token")).toBe("fresh-sign-in");
	});
});
