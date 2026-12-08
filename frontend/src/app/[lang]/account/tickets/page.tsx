import { Smile } from "lucide-react";
import Link from "next/link";
import { NewTicketForm } from "@/components/account/TicketForms";
import { utcDate } from "@/components/account/TransactionTable";
import { buttonClasses } from "@/components/ui/Button";
import { listTickets } from "@/lib/account/support";
import { accountContext, Card, PageHeader } from "../shared";

export default async function TicketsPage({
	params,
	searchParams,
}: PageProps<"/[lang]/account/tickets">) {
	const { lang, t } = await accountContext(params);
	const oldest = (await searchParams).sort === "oldest";
	const tickets = await listTickets();
	if (oldest) tickets.reverse();
	const base = `/${lang}/account/tickets`;
	return (
		<>
			<PageHeader section={t.nav.myAccount} title={t.nav.tickets} />
			<form method="get" action={base} className="mb-4 flex justify-end gap-3">
				<label className="flex flex-col gap-1 text-xs text-muted">
					{t.sortBy}
					<select
						name="sort"
						defaultValue={oldest ? "oldest" : "newest"}
						className="h-9 w-56 rounded-control border border-white/30 bg-card px-3 text-sm text-foreground"
					>
						<option value="newest">{t.newest}</option>
						<option value="oldest">{t.oldest}</option>
					</select>
				</label>
				<button
					type="submit"
					className={buttonClasses("outline", "sm", "self-end")}
				>
					{t.filter}
				</button>
			</form>
			{tickets.length === 0 ? (
				<div className="mb-6 flex flex-col items-center gap-2 rounded-control bg-card px-4 py-12 text-center">
					<Smile aria-hidden size={28} className="text-primary" />
					<p className="font-extrabold uppercase">{t.noTickets}</p>
					<p className="text-xs text-muted">{t.noTicketsNote}</p>
				</div>
			) : (
				<ul className="mb-6 flex flex-col gap-2">
					{tickets.map((tk) => (
						<li key={tk.id}>
							<Link
								href={`${base}/${tk.id}`}
								className="flex items-center justify-between gap-4 rounded-control bg-card px-5 py-4 hover:bg-surface-2/40"
							>
								<span className="min-w-0">
									<span className="block truncate font-bold">{tk.subject}</span>
									<span className="text-xs text-muted">
										{t.updated} {utcDate(tk.updatedAt)}
									</span>
								</span>
								<span className="shrink-0 text-xs uppercase">
									{t.ticketStatus[tk.status]}
								</span>
							</Link>
						</li>
					))}
				</ul>
			)}
			<Card title={t.newTicket}>
				<NewTicketForm t={t} lang={lang} />
			</Card>
		</>
	);
}
