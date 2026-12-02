import { CircleCheck } from "lucide-react";
import { mockOrders } from "@/lib/account/mock";
import { accountContext, PageHeader, td, th } from "../../shared";

const field =
	"h-10 rounded-control border border-white/30 bg-card px-3 text-sm";

// TODO(balance): real wallet transactions; filters and export are inert.
export default async function TransactionsPage({
	params,
}: PageProps<"/[lang]/account/balance/transactions">) {
	const { t } = await accountContext(params);
	const rows = mockOrders.filter((o) => o.status === "fulfilled");
	return (
		<>
			<PageHeader section={t.nav.balance} title={t.nav.transactions} />
			<div className="mb-6 flex flex-wrap items-start gap-4">
				<select aria-label={t.allTransactions} className={`${field} w-52`}>
					<option>{t.allTransactions}</option>
				</select>
				<select aria-label={t.allTypes} className={`${field} w-52`}>
					<option>{t.allTypes}</option>
				</select>
				<div>
					<input
						type="date"
						aria-label={t.dateRange}
						className={`${field} w-52`}
					/>
					<p className="mt-1 flex gap-2 text-xs text-muted-2">
						<span>{t.lastDay}</span>
						<span>{t.lastMonth}</span>
						<span>{t.thisYear}</span>
					</p>
				</div>
				<div className="flex items-center gap-1">
					<input
						type="number"
						aria-label={t.amountFrom}
						placeholder={t.amountFrom}
						className={`${field} w-28`}
					/>
					<span aria-hidden>-</span>
					<input
						type="number"
						aria-label={t.amountTo}
						placeholder={t.amountTo}
						className={`${field} w-28`}
					/>
				</div>
				<input
					aria-label={t.productName}
					placeholder={t.productName}
					className={`${field} w-52`}
				/>
				<input
					aria-label={t.orderNumber}
					placeholder={t.orderNumber}
					className={`${field} w-52`}
				/>
				<input
					aria-label={t.transactionId}
					placeholder={t.transactionId}
					className={`${field} w-52`}
				/>
				<button
					type="button"
					className="h-10 text-sm text-muted-2 hover:text-foreground"
				>
					{t.resetFilters}
				</button>
			</div>
			<div className="mb-4 flex items-center justify-end gap-4">
				<button
					type="button"
					disabled
					className="h-10 rounded-control border border-white/40 px-6 text-sm disabled:opacity-60"
				>
					{t.exportCsv}
				</button>
				<p className="text-xs text-muted">{t.utcNote}</p>
			</div>
			<div className="overflow-x-auto rounded-control bg-card">
				<table className="w-full min-w-[44rem]">
					<thead className="bg-surface-2/40">
						<tr>
							<th className={th}>{t.txCol.date}</th>
							<th className={th}>{t.txCol.id}</th>
							<th className={th}>{t.txCol.type}</th>
							<th className={th}>{t.txCol.details}</th>
							<th className={`${th} text-right`}>{t.txCol.amount}</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((o) => (
							<tr key={o.id} className="border-t border-white/10">
								<td className={td}>
									<span className="flex items-center gap-2">
										<CircleCheck
											aria-hidden
											size={16}
											className="text-success"
										/>
										{o.date}
									</span>
								</td>
								<td className={`${td} font-mono text-xs`}>{o.id}</td>
								<td className={td}>{t.txPurchase}</td>
								<td className={`${td} text-muted`}>
									{t.txOrder} {o.id}
								</td>
								<td className={`${td} text-right font-bold`}>-{o.total}</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</>
	);
}
