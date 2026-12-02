import { Gift } from "lucide-react";
import { accountContext, PageHeader } from "../../shared";

// TODO(balance): redeem codes into the wallet.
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
				<form className="flex w-full max-w-md flex-col gap-4">
					<label
						htmlFor="gift-code"
						className="text-xs font-bold uppercase text-muted"
					>
						{t.redeemCode}
					</label>
					<input
						id="gift-code"
						name="code"
						autoComplete="off"
						className="h-11 rounded-control border border-white/30 bg-bg-2 px-3"
					/>
					<button
						type="submit"
						disabled
						className="h-11 rounded-control bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60"
					>
						{t.apply}
					</button>
				</form>
			</div>
		</>
	);
}
