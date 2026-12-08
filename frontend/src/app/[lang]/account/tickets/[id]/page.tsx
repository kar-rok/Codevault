import Link from "next/link";
import { notFound } from "next/navigation";
import { CloseTicketButton, ReplyForm } from "@/components/account/TicketForms";
import { utcDate } from "@/components/account/TransactionTable";
import { getTicket } from "@/lib/account/support";
import { accountContext, PageHeader } from "../../shared";

// Bodies render as text (React escapes them); whitespace-pre-wrap keeps the
// writer's line breaks without any markup.
export default async function TicketPage({
	params,
}: PageProps<"/[lang]/account/tickets/[id]">) {
	const { lang, t } = await accountContext(params);
	const { id } = await params;
	const thread = await getTicket(id);
	if (!thread) notFound();
	const { ticket, messages } = thread;
	const closed = ticket.status === "closed";
	return (
		<>
			<PageHeader section={t.nav.tickets} title={ticket.subject} />
			<div className="mb-4 flex items-center justify-between gap-4">
				<Link href={`/${lang}/account/tickets`} className="text-sm underline">
					{t.allTickets}
				</Link>
				<span className="text-xs uppercase">
					{t.ticketStatus[ticket.status]}
				</span>
			</div>
			<ol className="mb-6 flex max-w-3xl flex-col gap-3">
				{messages.map((m, i) => (
					<li
						// Messages have no id; the thread order never changes.
						// biome-ignore lint/suspicious/noArrayIndexKey: append-only thread.
						key={i}
						className={`rounded-control p-4 ${
							m.author === "support" ? "bg-primary/15" : "bg-card"
						}`}
					>
						<p className="mb-2 text-xs text-muted">
							<b>{m.author === "support" ? t.supportTeam : t.you}</b> ·{" "}
							{utcDate(m.createdAt)}
						</p>
						<p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
					</li>
				))}
			</ol>
			<div className="max-w-3xl">
				{closed ? (
					<p className="rounded-control bg-surface-2 p-3 text-sm">
						{t.ticketClosed}
					</p>
				) : (
					<div className="flex flex-col gap-4">
						<ReplyForm t={t} id={ticket.id} />
						<CloseTicketButton t={t} id={ticket.id} />
					</div>
				)}
			</div>
		</>
	);
}
