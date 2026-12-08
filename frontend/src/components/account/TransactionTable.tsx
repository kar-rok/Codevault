import type { Dictionary } from "@/i18n/dictionaries";
import type { TxView } from "@/lib/account/wallet";
import { formatEur } from "@/lib/catalog/format";

type Labels = Dictionary["account"];

const th = "px-4 py-3 text-left text-xs font-bold uppercase text-muted";
const td = "px-4 py-3 text-sm";

// Times are shown in UTC, matching the CSV export.
export const utcDate = (iso: string) =>
	iso ? `${iso.slice(0, 16).replace("T", " ")} UTC` : "";

export function TransactionTable({ t, rows }: { t: Labels; rows: TxView[] }) {
	if (rows.length === 0)
		return (
			<p className="rounded-control bg-primary/15 px-4 py-3 text-sm">
				{t.noResults}
			</p>
		);
	// relative: holds any sr-only cell, which would escape the scroller.
	return (
		<div className="relative overflow-x-auto rounded-control bg-card">
			<table className="w-full min-w-[40rem]">
				<thead className="bg-surface-2/40">
					<tr>
						<th className={th}>{t.txCol.date}</th>
						<th className={th}>{t.txCol.id}</th>
						<th className={th}>{t.txCol.type}</th>
						<th className={`${th} text-right`}>{t.txCol.amount}</th>
					</tr>
				</thead>
				<tbody>
					{rows.map((r) => (
						<tr key={r.id} className="border-t border-white/10">
							<td className={td}>{utcDate(r.createdAt)}</td>
							<td className={`${td} font-mono text-xs`}>{r.orderId || r.id}</td>
							<td className={td}>{t.txKind[r.kind]}</td>
							<td
								className={`${td} text-right font-bold ${
									r.amountCents > 0 ? "text-success" : ""
								}`}
							>
								{r.amountCents > 0 ? "+" : ""}
								{formatEur(r.amountCents)}
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}
