// @vitest-environment node
import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError } from "@connectrpc/connect";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	MessageAuthor,
	TicketStatus,
} from "@/gen/codevault/support/v1/support_service_pb";

const client = vi.hoisted(() => ({
	listTickets: vi.fn(),
	getTicket: vi.fn(),
	createTicket: vi.fn(),
	reply: vi.fn(),
	closeTicket: vi.fn(),
}));
vi.mock("@/lib/grpc/client", () => ({ supportClient: () => client }));

const { closeTicket, createTicket, getTicket, listTickets, replyToTicket } =
	await import("./support");

const ID = "tkt-abcdefghijkl";
const at = timestampFromDate(new Date("2026-12-07T10:00:00Z"));
const ticket = {
	id: ID,
	subject: "Hi",
	status: TicketStatus.ANSWERED,
	createdAt: at,
	updatedAt: at,
};

beforeEach(() => vi.clearAllMocks());

describe("support wrappers", () => {
	it("lists tickets", async () => {
		client.listTickets.mockResolvedValue({ tickets: [ticket] });
		expect(await listTickets()).toEqual([
			{
				id: ID,
				subject: "Hi",
				status: "answered",
				createdAt: "2026-12-07T10:00:00.000Z",
				updatedAt: "2026-12-07T10:00:00.000Z",
			},
		]);
	});

	it("reads a thread; unknown or malformed ids are null", async () => {
		client.getTicket.mockResolvedValue({
			ticket,
			messages: [
				{ author: MessageAuthor.USER, body: "q", createdAt: at },
				{ author: MessageAuthor.SUPPORT, body: "a", createdAt: at },
			],
		});
		const thread = await getTicket(ID);
		expect(thread?.messages.map((m) => m.author)).toEqual(["user", "support"]);
		expect(await getTicket("tkt-x' OR 1=1--")).toBeNull();
		expect(client.getTicket).toHaveBeenCalledTimes(1);
		client.getTicket.mockRejectedValue(new ConnectError("x", Code.NotFound));
		expect(await getTicket(ID)).toBeNull();
	});

	it("creates, replies and closes", async () => {
		client.createTicket.mockResolvedValue({ ticket });
		client.reply.mockResolvedValue({ ticket });
		client.closeTicket.mockResolvedValue({ ticket });
		expect(await createTicket("Hi", "line\nline")).toEqual({
			ok: true,
			id: ID,
		});
		expect(await replyToTicket(ID, "more")).toEqual({ ok: true, id: ID });
		expect(await closeTicket(ID)).toEqual({ ok: true, id: ID });
	});

	it("refuses bad input before any call", async () => {
		expect(await createTicket("", "b")).toEqual({
			ok: false,
			error: "invalid",
		});
		expect(await createTicket("a\nb", "b")).toEqual({
			ok: false,
			error: "invalid",
		});
		expect(await createTicket("s", "x".repeat(4001))).toEqual({
			ok: false,
			error: "invalid",
		});
		expect(await replyToTicket("nope", "b")).toEqual({
			ok: false,
			error: "invalid",
		});
		expect(await closeTicket("nope")).toEqual({ ok: false, error: "invalid" });
		expect(client.createTicket).not.toHaveBeenCalled();
		expect(client.reply).not.toHaveBeenCalled();
		expect(client.closeTicket).not.toHaveBeenCalled();
	});

	it.each([
		[Code.FailedPrecondition, "closed"],
		[Code.ResourceExhausted, "limited"],
		[Code.NotFound, "invalid"],
	] as const)("a reply refused with %s is %s", async (code, error) => {
		client.reply.mockRejectedValue(new ConnectError("x", code));
		expect(await replyToTicket(ID, "b")).toEqual({ ok: false, error });
	});
});
