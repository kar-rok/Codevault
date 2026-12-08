import { Gift } from "lucide-react";
import { RedeemForm } from "@/components/account/RedeemForm";
import { accountContext, PageHeader } from "../../shared";

export default async function RedeemPage({
	params,
}: PageProps<"/[lang]/account/balance/redeem">) {
	const { t } = await accountContext(params);
	return (
		<>
			<PageHeader section={t.nav.balance} title={t.nav.redeem} hideTitle />
			<div className="flex flex-col items-center rounded-control bg-card px-4 py-12 text-center">
				<span className="mb-4 flex size-14 items-center justify-center rounded-full bg-surface-2">
					<Gift aria-hidden size={26} className="text-primary" />
				</span>
				<h2 className="mb-2 text-3xl font-extrabold">{t.redeemTitle}</h2>
				<p className="mb-8 text-muted">{t.redeemLead}</p>
				<RedeemForm t={t} />
			</div>
		</>
	);
}
