// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const updateUser = vi.fn();
vi.mock("@/lib/auth/auth", () => ({
	getAuth: () => ({ api: { updateUser } }),
}));
let session: { id: string } | null = { id: "u1" };
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
	redirect: (to: string) => {
		throw new Error(`REDIRECT ${to}`);
	},
}));
const wallet = vi.hoisted(() => ({ redeem: vi.fn() }));
vi.mock("@/lib/account/wallet", () => wallet);
const support = vi.hoisted(() => ({
	createTicket: vi.fn(),
	replyToTicket: vi.fn(),
	closeTicket: vi.fn(),
}));
vi.mock("@/lib/account/support", () => support);

const actions = await import("./account");
const form = (fields: Record<string, string>) => {
	const f = new FormData();
	for (const [k, v] of Object.entries(fields)) f.set(k, v);
	return f;
};

beforeEach(() => {
	vi.clearAllMocks();
	session = { id: "u1" };
});

describe("account actions", () => {
	it("the name edit calls updateUser with the trimmed name", async () => {
		updateUser.mockResolvedValue({ status: true });
		expect(
			await actions.updateNameAction({}, form({ name: "  Ann  " })),
		).toEqual({ ok: true });
		expect(updateUser).toHaveBeenCalledWith({
			body: { name: "Ann" },
			headers: expect.any(Headers),
		});
	});

	it.each(["", "   ", "a".repeat(65), "a\nb"])(
		"refuses the name %j",
		async (name) => {
			expect(await actions.updateNameAction({}, form({ name }))).toEqual({
				error: "invalid",
			});
			expect(updateUser).not.toHaveBeenCalled();
		},
	);

	it("redeem passes the code through for a signed-in user only", async () => {
		wallet.redeem.mockResolvedValue({
			ok: true,
			creditedCents: 500,
			balanceCents: 2500,
		});
		expect(
			await actions.redeemAction(null, form({ code: "CODEVAULT-5" })),
		).toEqual({
			ok: true,
			creditedCents: 500,
			balanceCents: 2500,
		});
		session = null;
		expect(
			await actions.redeemAction(null, form({ code: "CODEVAULT-5" })),
		).toEqual({
			ok: false,
			error: "failed",
		});
		expect(wallet.redeem).toHaveBeenCalledTimes(1);
	});

	it("a new ticket opens its thread", async () => {
		support.createTicket.mockResolvedValue({
			ok: true,
			id: "tkt-abcdefghijkl",
		});
		await expect(
			actions.createTicketAction(
				{},
				form({ lang: "en", subject: " Hi ", body: " help " }),
			),
		).rejects.toThrow("REDIRECT /en/account/tickets/tkt-abcdefghijkl");
		expect(support.createTicket).toHaveBeenCalledWith("Hi", "help");
	});

	it("reply and close report errors", async () => {
		support.replyToTicket.mockResolvedValue({ ok: false, error: "closed" });
		expect(
			await actions.replyTicketAction(
				{},
				form({ id: "tkt-abcdefghijkl", body: "x" }),
			),
		).toEqual({ error: "closed" });
		support.closeTicket.mockResolvedValue({ ok: true, id: "tkt-abcdefghijkl" });
		expect(
			await actions.closeTicketAction({}, form({ id: "tkt-abcdefghijkl" })),
		).toEqual({});
	});
});
