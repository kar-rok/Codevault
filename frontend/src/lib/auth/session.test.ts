import { describe, expect, it, vi } from "vitest";

// During `next build`, headers() throws to mark the route dynamic. It must run
// before getAuth(), which needs production env the build does not have.
const getAuth = vi.fn();
vi.mock("./auth", () => ({ getAuth: () => getAuth() }));
vi.mock("next/headers", () => ({
	headers: async () => {
		throw new Error("DYNAMIC_SERVER_USAGE");
	},
}));

const { currentSession } = await import("./session");

describe("currentSession", () => {
	it("reads the request headers before building auth", async () => {
		await expect(currentSession()).rejects.toThrow("DYNAMIC_SERVER_USAGE");
		expect(getAuth).not.toHaveBeenCalled();
	});
});
