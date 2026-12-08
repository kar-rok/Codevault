import { describe, expect, it } from "vitest";
import { stripeEnv } from "./stripe-env";

const TEST_KEYS = {
	STRIPE_SECRET_KEY: "sk_test_x",
	STRIPE_PUBLISHABLE_KEY: "pk_test_x",
	STRIPE_WEBHOOK_SECRET: "whsec_x",
};
const env = (vars: Record<string, string | undefined>) =>
	vars as unknown as NodeJS.ProcessEnv;

describe("stripeEnv", () => {
	it("is null in dev without a secret key, so the mock card is used", () => {
		expect(stripeEnv(env({ NODE_ENV: "development" }))).toBeNull();
		expect(
			stripeEnv(
				env({ NODE_ENV: "development", STRIPE_PUBLISHABLE_KEY: "pk_test_x" }),
			),
		).toBeNull();
	});

	it("returns the keys, with the webhook secret optional in dev", () => {
		expect(
			stripeEnv(
				env({
					NODE_ENV: "development",
					STRIPE_SECRET_KEY: "sk_test_x",
					STRIPE_PUBLISHABLE_KEY: "pk_test_x",
				}),
			),
		).toEqual({
			secretKey: "sk_test_x",
			publishableKey: "pk_test_x",
			webhookSecret: "",
		});
	});

	it("requires all three variables in production, naming the missing one", () => {
		for (const name of Object.keys(TEST_KEYS)) {
			expect(() =>
				stripeEnv(env({ ...TEST_KEYS, NODE_ENV: "production", [name]: "" })),
			).toThrow(name);
		}
		expect(stripeEnv(env({ ...TEST_KEYS, NODE_ENV: "production" }))).toEqual({
			secretKey: "sk_test_x",
			publishableKey: "pk_test_x",
			webhookSecret: "whsec_x",
		});
	});

	it.each([
		["STRIPE_SECRET_KEY", "sk_live_x"],
		["STRIPE_SECRET_KEY", "rk_live_x"],
		["STRIPE_PUBLISHABLE_KEY", "pk_live_x"],
	])("refuses a live key in %s (%s)", (name, value) => {
		for (const NODE_ENV of ["production", "development"]) {
			expect(() =>
				stripeEnv(env({ ...TEST_KEYS, NODE_ENV, [name]: value })),
			).toThrow(name);
		}
	});

	it("points at stripe-mock only outside production", () => {
		expect(
			stripeEnv(
				env({
					...TEST_KEYS,
					NODE_ENV: "test",
					STRIPE_API_BASE: "http://localhost:12111",
				}),
			),
		).toMatchObject({
			api: { host: "localhost", port: 12111, protocol: "http" },
		});
		expect(
			stripeEnv(
				env({
					...TEST_KEYS,
					NODE_ENV: "production",
					STRIPE_API_BASE: "http://localhost:12111",
				}),
			),
		).not.toHaveProperty("api");
	});
});
