import { TransactionTable } from "@/components/account/TransactionTable";
import { getBalance, listTransactions } from "@/lib/account/wallet";
import { formatEur } from "@/lib/catalog/format";
import { accountContext, Card, PageHeader } from "../../shared";

export default async function CashbackPage({
	params,
}: PageProps<"/[lang]/account/balance/cashback">) {
	const { t } = await accountContext(params);
	const [balance, { rows }] = await Promise.all([
		getBalance(),
		listTransactions("cashback"),
	]);
	return (
		<>
			<PageHeader section={t.nav.balance} title={t.nav.cashback} />
			<Card title={t.cashbackBalance} className="mb-6">
				<ol className="mb-4 list-inside list-decimal text-xs text-muted">
					{t.cashbackRules.map((rule) => (
						<li key={rule}>{rule}</li>
					))}
				</ol>
				<p className="text-xs text-muted">{t.cashbackEarned}</p>
				<p className="text-3xl font-extrabold text-success">
					{formatEur(balance.cashbackCents)}
				</p>
				<p className="text-xs text-muted">
					{t.totalWallet} <b>{formatEur(balance.balanceCents)}</b>
				</p>
			</Card>
			<TransactionTable t={t} rows={rows} />
		</>
	);
}
