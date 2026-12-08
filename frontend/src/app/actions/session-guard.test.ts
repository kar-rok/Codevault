// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

// Signed out, with every way out of the action recorded: any backend, auth
// or Stripe call made without a session is a failure.
const reached: string[] = [];
const recorder = (name: string) =>
	new Proxy(
		{},
		{
			get: (_, method: string) => {
				if (method === "then") return undefined;
				return (..._args: unknown[]) => {
					reached.push(`${name}.${method}`);
					return Promise.resolve({});
				};
			},
		},
	);
vi.mock("@/lib/grpc/client", () => ({
	ordersClient: () => recorder("orders"),
	walletClient: () => recorder("wallet"),
	supportClient: () => recorder("support"),
	authStoreClient: () => recorder("authStore"),
	catalogClient: () => recorder("catalog"),
}));
vi.mock("@/lib/auth/auth", () => ({
	getAuth: () => ({ api: recorder("auth") }),
}));
vi.mock("@/lib/stripe/client", () => ({
	stripeClient: () => recorder("stripe"),
	stripeConfig: () => ({ publishableKey: "pk_test_guard" }),
}));
vi.mock("@/lib/stripe/settle", () => ({
	settleTopUpReturn: async () => {
		reached.push("stripe.settleTopUpReturn");
		return "credited";
	},
}));
vi.mock("@/lib/auth/session", () => ({
	getSession: async () => null,
	currentSession: async () => null,
	sessionToken: async () => null,
}));
vi.mock("next/headers", () => ({
	headers: async () => new Headers(),
	cookies: async () => ({ get: () => undefined, set: vi.fn() }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
	redirect: (to: string) => {
		throw new Error(`REDIRECT ${to}`);
	},
}));

const MODULES = {
	account: await import("./account"),
	"connected-apps": await import("./connected-apps"),
	sessions: await import("./sessions"),
	"top-up": await import("./top-up"),
};

// Well-formed input, so only the missing session can stop the action.
const form = () => {
	const f = new FormData();
	for (const [k, v] of Object.entries({
		lang: "en",
		name: "Ann",
		code: "CODEVAULT-5",
		subject: "Key does not work",
		body: "Hello",
		id: "tkt-abcdefghijkl",
		accountId: "acc-1",
		cents: "500",
	}))
		f.set(k, v);
	return f;
};

type Action = (...args: unknown[]) => Promise<unknown>;

async function callSignedOut(name: string, action: Action) {
	if (name === "confirmTopUp") return action("pi_abc123");
	// useActionState actions take (prev, form); form actions take (form).
	return action.length >= 2 ? action(undefined, form()) : action(form());
}

describe("session guard", () => {
	it("every account action refuses a missing session", async () => {
		const results: Record<string, unknown> = {};
		for (const [file, mod] of Object.entries(MODULES)) {
			for (const [name, action] of Object.entries(mod)) {
				reached.length = 0;
				const outcome = await callSignedOut(name, action as Action).then(
					(value) => value,
					(err: Error) => err.message,
				);
				results[`${file}.${name}`] = outcome;
				expect(reached, `${file}.${name} reached ${reached}`).toEqual([]);
				const refused =
					outcome === undefined ||
					(typeof outcome === "string" &&
						outcome.startsWith("REDIRECT /en/login")) ||
					(typeof outcome === "object" &&
						outcome !== null &&
						("error" in outcome ||
							("ok" in outcome && outcome.ok === false) ||
							("status" in outcome && outcome.status === "failed")));
				expect(refused, `${file}.${name} → ${JSON.stringify(outcome)}`).toBe(
					true,
				);
			}
		}
		expect(Object.keys(results).length).toBeGreaterThanOrEqual(9);
	});
});
