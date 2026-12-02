import { Info } from "lucide-react";
import { accountContext, Card, PageHeader } from "../../shared";

// TODO(balance): real bonus balance and transfer.
export default async function BonusPage({
	params,
}: PageProps<"/[lang]/account/balance/bonus">) {
	const { t } = await accountContext(params);
	return (
		<>
			<PageHeader section={t.nav.balance} title={t.nav.bonus} />
			<Card title={t.bonusBalance} className="max-w-xl">
				<div className="grid grid-cols-2 gap-6">
					<div>
						<p className="text-sm">{t.availableToTransfer}</p>
						<p className="mb-3 text-4xl font-extrabold text-success">€0.00</p>
						<p className="text-sm">{t.walletBalance}</p>
						<p className="mb-3 text-xl font-bold text-muted">€0.00</p>
						<button
							type="button"
							disabled
							className="h-10 rounded-control border border-white/40 px-4 text-sm disabled:opacity-60"
						>
							{t.transferToWallet}
						</button>
						<p className="mt-1 text-xs text-muted">
							{t.minAmount} <b>€5.00</b>
						</p>
					</div>
					<div>
						<p className="text-sm">{t.frozenBonus}</p>
						<p className="flex items-center gap-2 text-xl font-bold text-muted-2">
							€0.00
							<Info aria-label={t.frozenNote} size={16} />
						</p>
					</div>
				</div>
			</Card>
		</>
	);
}
