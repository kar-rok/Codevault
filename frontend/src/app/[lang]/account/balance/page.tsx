import { BalanceCard } from "@/components/account/BalanceCard";
import { accountContext, PageHeader } from "../shared";

export default async function BalancePage({
	params,
}: PageProps<"/[lang]/account/balance">) {
	const { t } = await accountContext(params);
	return (
		<>
			<PageHeader section={t.nav.balance} title={t.nav.wallet} />
			<BalanceCard t={t} />
		</>
	);
}
