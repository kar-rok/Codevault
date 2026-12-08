import Link from "next/link";
import { TransactionTable } from "@/components/account/TransactionTable";
import { buttonClasses } from "@/components/ui/Button";
import { isTxKind, listTransactions, TX_KINDS } from "@/lib/account/wallet";
import { accountContext, PageHeader } from "../../shared";

const first = (v: string | string[] | undefined) =>
	Array.isArray(v) ? v[0] : v;

// Filters are a plain GET form, so a filtered page is a shareable link and
// works without JavaScript. Pages go back in time by cursor.
export default async function TransactionsPage({
	params,
	searchParams,
}: PageProps<"/[lang]/account/balance/transactions">) {
	const { lang, t } = await accountContext(params);
	const search = await searchParams;
	const raw = first(search.kind);
	const kind = isTxKind(raw) ? raw : undefined;
	const cursor = first(search.cursor);
	const { rows, nextCursor } = await listTransactions(kind, cursor);
	const base = `/${lang}/account/balance/transactions`;
	const query = (extra: Record<string, string> = {}) => {
		const q = new URLSearchParams({ ...(kind && { kind }), ...extra });
		const s = q.toString();
		return s ? `?${s}` : "";
	};
	return (
		<>
			<PageHeader section={t.nav.balance} title={t.nav.transactions} />
			<div className="mb-6 flex flex-wrap items-end justify-between gap-4">
				<form method="get" action={base} className="flex items-end gap-3">
					<label className="flex flex-col gap-1 text-xs text-muted">
						{t.txCol.type}
						<select
							name="kind"
							defaultValue={kind ?? ""}
							className="h-10 w-52 rounded-control border border-white/30 bg-card px-3 text-sm text-foreground"
						>
							<option value="">{t.allTypes}</option>
							{TX_KINDS.map((k) => (
								<option key={k} value={k}>
									{t.txKind[k]}
								</option>
							))}
						</select>
					</label>
					<button type="submit" className={buttonClasses("outline", "md")}>
						{t.filter}
					</button>
				</form>
				<div className="flex items-center gap-4">
					<a
						href={`${base}/export${query()}`}
						download
						className={buttonClasses("outline", "md")}
					>
						{t.exportCsv}
					</a>
					<p className="text-xs text-muted">{t.utcNote}</p>
				</div>
			</div>
			<TransactionTable t={t} rows={rows} />
			<nav
				className="mt-4 flex justify-end gap-3"
				aria-label={t.nav.transactions}
			>
				{cursor && (
					<Link
						href={`${base}${query()}`}
						className={buttonClasses("outline", "sm")}
					>
						{t.newer}
					</Link>
				)}
				{nextCursor && (
					<Link
						href={`${base}${query({ cursor: nextCursor })}`}
						className={buttonClasses("outline", "sm")}
					>
						{t.older}
					</Link>
				)}
			</nav>
		</>
	);
}
