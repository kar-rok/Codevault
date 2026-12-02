import { mockOrders } from "@/lib/account/mock";
import { accountContext, PageHeader, td, th } from "../shared";

// TODO(checkout): real orders; search and details are inert for now.
export default async function OrdersPage({
	params,
}: PageProps<"/[lang]/account/orders">) {
	const { t } = await accountContext(params);
	return (
		<>
			<PageHeader section={t.nav.myAccount} title={t.nav.orders} />
			<div className="mb-4 flex items-center gap-4">
				<input
					type="search"
					aria-label={t.searchOrders}
					placeholder={t.searchOrders}
					className="h-9 w-64 rounded-control border border-white/30 bg-card px-3 text-sm"
				/>
				<button
					type="button"
					className="text-sm text-muted-2 hover:text-foreground"
				>
					{t.resetFilters}
				</button>
			</div>
			<div className="overflow-x-auto rounded-control bg-card">
				<table className="w-full min-w-[48rem]">
					<thead className="bg-surface-2/40">
						<tr>
							<th className={th}>{t.col.date}</th>
							<th className={th}>{t.col.status}</th>
							<th className={th}>{t.col.title}</th>
							<th className={th}>{t.col.orderId}</th>
							<th className={th}>{t.col.payment}</th>
							<th className={`${th} text-right`}>{t.col.total}</th>
							<th className={th}>
								<span className="sr-only">{t.details}</span>
							</th>
						</tr>
					</thead>
					<tbody>
						{mockOrders.map((o) => (
							<tr key={o.id} className="border-t border-white/10">
								<td className={td}>{o.date}</td>
								<td
									className={`${td} text-xs font-bold uppercase ${o.status === "fulfilled" ? "text-success" : "text-danger"}`}
								>
									{t.status[o.status]}
								</td>
								<td className={td}>{o.title}</td>
								<td className={`${td} font-mono text-xs`}>{o.id}</td>
								<td className={td}>{o.payment}</td>
								<td className={`${td} text-right font-bold`}>{o.total}</td>
								<td className={`${td} text-right text-muted-2`}>{t.details}</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</>
	);
}
