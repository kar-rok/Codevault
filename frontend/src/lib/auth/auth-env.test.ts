import { describe, expect, it } from "vitest";
import { authEnv } from "./auth-env";

const full = {
	NODE_ENV: "production",
	BETTER_AUTH_SECRET: "s",
	BETTER_AUTH_URL: "https://codevault.example",
	TURNSTILE_SECRET_KEY: "t",
	TURNSTILE_SITE_KEY: "k",
	RESEND_API_KEY: "r",
	EMAIL_FROM: "Codevault <no-reply@codevault.example>",
} as NodeJS.ProcessEnv;

describe("authEnv", () => {
	it.each(Object.keys(full).filter((k) => k !== "NODE_ENV"))(
		"production without %s throws naming it",
		(name) => {
			expect(() => authEnv({ ...full, [name]: "" })).toThrow(name);
		},
	);

	it("production with everything set passes", () => {
		expect(authEnv(full).resendApiKey).toBe("r");
	});

	it.each([
		["TURNSTILE_SITE_KEY", "1x00000000000000000000AA"],
		["TURNSTILE_SITE_KEY", "2x00000000000000000000AB"],
		["TURNSTILE_SITE_KEY", "3x00000000000000000000FF"],
		["TURNSTILE_SECRET_KEY", "1x0000000000000000000000000000000AA"],
		["TURNSTILE_SECRET_KEY", "2x0000000000000000000000000000000AA"],
	])("production refuses %s test key %s", (name, key) => {
		expect(() => authEnv({ ...full, [name]: key })).toThrow(name);
	});

	it("production accepts a real-looking key", () => {
		const env = authEnv({
			...full,
			TURNSTILE_SITE_KEY: "0x4AAAAAAAAbcdefGHIJKL",
		});
		expect(env.turnstileSiteKey).toBe("0x4AAAAAAAAbcdefGHIJKL");
	});

	it("enables an OAuth provider only when both its keys are set", () => {
		const env = authEnv({
			NODE_ENV: "development",
			GITHUB_CLIENT_ID: "gh-id",
			GITHUB_CLIENT_SECRET: "gh-secret",
			GOOGLE_CLIENT_ID: "g-id",
		} as NodeJS.ProcessEnv);
		expect(env.github).toEqual({
			clientId: "gh-id",
			clientSecret: "gh-secret",
		});
		expect(env.google).toBeUndefined();
	});

	it("production starts without any OAuth keys", () => {
		const env = authEnv(full);
		expect(env.github).toBeUndefined();
		expect(env.google).toBeUndefined();
	});

	it("dev falls back to test keys and no Resend", () => {
		const env = authEnv({ NODE_ENV: "development" } as NodeJS.ProcessEnv);
		expect(env.turnstileSecretKey).toBe("1x0000000000000000000000000000000AA");
		expect(env.turnstileSiteKey).toBe("1x00000000000000000000AA");
		expect(env.resendApiKey).toBeUndefined();
	});
});
