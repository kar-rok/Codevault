import { Smile } from "lucide-react";
import { accountContext, PageHeader } from "../shared";

// TODO(support): real tickets.
export default async function TicketsPage({
	params,
}: PageProps<"/[lang]/account/tickets">) {
	const { t } = await accountContext(params);
	return (
		<>
			<PageHeader section={t.nav.myAccount} title={t.nav.tickets} />
			<div className="mb-4 flex justify-end">
				<label className="flex flex-col gap-1 text-xs text-muted">
					{t.sortBy}
					<select className="h-9 w-56 rounded-control border border-white/30 bg-card px-3 text-sm text-foreground">
						<option>{t.newest}</option>
						<option>{t.oldest}</option>
					</select>
				</label>
			</div>
			<div className="flex flex-col items-center gap-2 rounded-control bg-card px-4 py-12 text-center">
				<Smile aria-hidden size={28} className="text-primary" />
				<p className="font-extrabold uppercase">{t.noTickets}</p>
				<p className="text-xs text-muted">{t.noTicketsNote}</p>
			</div>
		</>
	);
}
