// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

let token: string | null = null;
let incoming = new Headers();
vi.mock("server-only", () => ({}));
vi.mock("react", () => ({ cache: <T>(fn: T) => fn }));
vi.mock("next/headers", () => ({ headers: async () => incoming }));
vi.mock("@/lib/auth/session", () => ({ sessionToken: async () => token }));

const { sessionHeaders } = await import("./session-headers");

beforeEach(() => {
	token = null;
	incoming = new Headers();
});

describe("sessionHeaders", () => {
	it("carries the raw session token and client ip when signed in", async () => {
		token = "raw-token";
		incoming = new Headers({ "x-real-ip": " 203.0.113.7 " });
		expect(await sessionHeaders()).toEqual({
			"x-session-token": "raw-token",
			"x-client-ip": "203.0.113.7",
		});
	});

	it("omits the token when signed out and drops a malformed ip", async () => {
		incoming = new Headers({ "x-real-ip": "not-an-ip" });
		expect(await sessionHeaders()).toEqual({});
	});
});
