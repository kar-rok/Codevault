// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const unlinkAccount = vi.fn();
vi.mock("@/lib/auth/auth", () => ({
	getAuth: () => ({ api: { unlinkAccount } }),
}));
vi.mock("@/lib/auth/session", () => ({
	getSession: async () => ({ id: "u1" }),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), refresh: vi.fn() }));

const { unlinkProviderAction } = await import("./connected-apps");
const run = (id?: unknown) => {
	const form = new FormData();
	if (id !== undefined) form.set("accountId", id as string);
	return unlinkProviderAction(form);
};

describe("unlinkProviderAction", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		unlinkAccount.mockResolvedValue({ status: true });
	});

	it("unlinks the account through Better Auth, which checks ownership", async () => {
		await run("acc-1");
		expect(unlinkAccount).toHaveBeenCalledWith({
			body: { accountId: "acc-1" },
			headers: expect.any(Headers),
		});
	});

	it.each([
		["missing", undefined],
		["empty", ""],
		["injection", "x' OR 1=1--"],
		["too long", "a".repeat(65)],
	])("rejects %s ids before any call", async (_n, id) => {
		await run(id);
		expect(unlinkAccount).not.toHaveBeenCalled();
	});

	it("a refused unlink does not throw", async () => {
		unlinkAccount.mockRejectedValue(new Error("FORBIDDEN"));
		vi.spyOn(console, "error").mockImplementation(() => {});
		await expect(run("acc-1")).resolves.toEqual({ ok: false });
	});
});
