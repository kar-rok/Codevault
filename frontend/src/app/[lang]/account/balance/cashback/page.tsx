import { CircleAlert } from "lucide-react";
import { accountContext, Card, PageHeader } from "../../shared";

// TODO(balance): real cashback ledger.
export default async function CashbackPage({
	params,
}: PageProps<"/[lang]/account/balance/cashback">) {
	const { t } = await accountContext(params);
	return (
		<>
			<PageHeader section={t.nav.balance} title={t.nav.cashback} />
			<Card title={t.cashbackBalance} className="mb-6">
				<ol className="mb-4 list-inside list-decimal text-xs text-muted">
					{t.cashbackRules.map((rule) => (
						<li key={rule}>{rule}</li>
					))}
				</ol>
				<p className="text-3xl font-extrabold text-success">€0.00</p>
				<p className="text-xs text-muted">
					{t.totalWallet} <b>€0.00</b>
				</p>
			</Card>
			<h2 className="mb-3 text-xs font-extrabold uppercase tracking-wide">
				{t.cashbackTransfers}
			</h2>
			<p className="flex items-center gap-2 rounded-control bg-primary/15 px-4 py-3 text-sm">
				<CircleAlert aria-hidden size={16} className="text-primary" />
				{t.noResults}
			</p>
		</>
	);
}
