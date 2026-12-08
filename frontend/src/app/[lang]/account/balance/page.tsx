import { BalanceCard } from "@/components/account/BalanceCard";
import { TopUp } from "@/components/account/TopUp";
import { getBalance } from "@/lib/account/wallet";
import { accountContext, PageHeader } from "../shared";

export default async function BalancePage({
	params,
}: PageProps<"/[lang]/account/balance">) {
	const { lang, t } = await accountContext(params);
	const balance = await getBalance();
	return (
		<>
			<PageHeader section={t.nav.balance} title={t.nav.wallet} />
			<BalanceCard t={t} lang={lang} balance={balance} />
			<TopUp lang={lang} labels={t.topUpPanel} />
		</>
	);
}
