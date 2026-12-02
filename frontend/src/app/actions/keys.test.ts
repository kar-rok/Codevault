// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORDER = "o-abcdefabcdef";
const TOKEN = "t".repeat(43);
let session: { username: string } | null = null;
const backend = {
	revealKey: vi.fn(),
	returnKey: vi.fn(),
	viewableOrder: vi.fn(),
	orderByToken: vi.fn(),
	keyOwner: vi.fn(),
};
vi.mock("@/lib/orders/backend", () => backend);
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session }));

const { revealKey, returnKey } = await import("./keys");
const key = { id: "k1", state: "revealed", code: "X" };

describe("key actions", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		session = null;
		backend.keyOwner.mockImplementation(async (token: string) => ({
			account: session?.username ?? "",
			orderId: ORDER,
			token,
		}));
	});

	it("builds the owner on the server, passing only the url token", async () => {
		backend.revealKey.mockResolvedValue(key);
		session = { username: "ann" };
		const res = await revealKey("k1", {
			token: TOKEN,
			account: "mallory",
		} as never);
		expect(res).toEqual(key);
		expect(backend.revealKey).toHaveBeenCalledWith("k1", {
			account: "ann",
			orderId: ORDER,
			token: TOKEN,
		});
	});

	it("conflict refetches the key's current state", async () => {
		backend.returnKey.mockResolvedValue({ error: "conflict" });
		backend.viewableOrder.mockResolvedValue({
			keys: [{ id: "k1", state: "refunded" }],
		});
		const res = await returnKey("k1", {});
		expect(res).toEqual({
			error: "conflict",
			key: { id: "k1", state: "refunded" },
		});
	});

	it("not found passes through", async () => {
		backend.revealKey.mockResolvedValue({ error: "notFound" });
		expect(await revealKey("k1", {})).toEqual({ error: "notFound" });
	});
});
