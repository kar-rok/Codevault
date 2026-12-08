import Link from "next/link";
import { notFound } from "next/navigation";
import { TicketThread } from "@/components/account/TicketForms";
import { getTicket } from "@/lib/account/support";
import { accountContext, PageHeader } from "../../shared";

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
			<TicketThread t={t} id={ticket.id} messages={messages} closed={closed} />
		</>
	);
}
