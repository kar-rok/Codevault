import "server-only";
import { timestampDate } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError } from "@connectrpc/connect";
import {
	type Message,
	MessageAuthor,
	type Ticket,
	TicketStatus,
} from "@/gen/codevault/support/v1/support_service_pb";
import { supportClient } from "@/lib/grpc/client";
import { hasControlChars } from "./text";

export const TICKET_ID = /^tkt-[a-z0-9]{12}$/;
export const SUBJECT_MAX = 120;
export const BODY_MAX = 4000;

export type TicketView = {
	id: string;
	subject: string;
	status: "open" | "answered" | "closed";
	/** ISO times. */
	createdAt: string;
	updatedAt: string;
};

export type MessageView = {
	author: "user" | "support";
	body: string;
	createdAt: string;
};

const STATUS: Record<number, TicketView["status"]> = {
	[TicketStatus.OPEN]: "open",
	[TicketStatus.ANSWERED]: "answered",
	[TicketStatus.CLOSED]: "closed",
};

const iso = (t: Ticket["createdAt"]) =>
	t ? timestampDate(t).toISOString() : "";

function toTicket(t: Ticket): TicketView {
	return {
		id: t.id,
		subject: t.subject,
		status: STATUS[t.status] ?? "open",
		createdAt: iso(t.createdAt),
		updatedAt: iso(t.updatedAt),
	};
}

function toMessage(m: Message): MessageView {
	return {
		author: m.author === MessageAuthor.SUPPORT ? "support" : "user",
		body: m.body,
		createdAt: iso(m.createdAt),
	};
}

// Same rules the backend enforces: no control characters except tab and
// newlines in bodies, none at all in subjects.
export const validSubject = (s: string) =>
	s.length > 0 && s.length <= SUBJECT_MAX && !hasControlChars(s);
export const validBody = (s: string) =>
	s.length > 0 && s.length <= BODY_MAX && !hasControlChars(s, true);

export async function listTickets(): Promise<TicketView[]> {
	const res = await supportClient().listTickets({});
	return res.tickets.map(toTicket);
}

export async function getTicket(
	id: string,
): Promise<{ ticket: TicketView; messages: MessageView[] } | null> {
	if (!TICKET_ID.test(id)) return null;
	try {
		const res = await supportClient().getTicket({ id });
		if (!res.ticket) return null;
		return {
			ticket: toTicket(res.ticket),
			messages: res.messages.map(toMessage),
		};
	} catch (err) {
		if (ConnectError.from(err).code === Code.NotFound) return null;
		throw err;
	}
}

export type WriteError = "invalid" | "closed" | "limited" | "failed";

function writeError(err: unknown): WriteError {
	switch (ConnectError.from(err).code) {
		case Code.InvalidArgument:
		case Code.NotFound:
			return "invalid";
		case Code.FailedPrecondition:
			return "closed";
		case Code.ResourceExhausted:
			return "limited";
		default:
			console.error("[support] write failed:", ConnectError.from(err).code);
			return "failed";
	}
}

type WriteResult = { ok: true; id: string } | { ok: false; error: WriteError };

async function write(
	call: () => Promise<{ ticket?: Ticket }>,
): Promise<WriteResult> {
	try {
		const { ticket } = await call();
		return ticket
			? { ok: true, id: ticket.id }
			: { ok: false, error: "failed" };
	} catch (err) {
		return { ok: false, error: writeError(err) };
	}
}

export function createTicket(subject: string, body: string) {
	if (!validSubject(subject) || !validBody(body))
		return Promise.resolve({ ok: false, error: "invalid" } as WriteResult);
	return write(() => supportClient().createTicket({ subject, body }));
}

export function replyToTicket(id: string, body: string) {
	if (!TICKET_ID.test(id) || !validBody(body))
		return Promise.resolve({ ok: false, error: "invalid" } as WriteResult);
	return write(() => supportClient().reply({ id, body }));
}

export function closeTicket(id: string) {
	if (!TICKET_ID.test(id))
		return Promise.resolve({ ok: false, error: "invalid" } as WriteResult);
	return write(() => supportClient().closeTicket({ id }));
}
