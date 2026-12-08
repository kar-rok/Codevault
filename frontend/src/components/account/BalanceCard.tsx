import { Gift, Plus } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Balance } from "@/lib/account/wallet";
import { formatEur } from "@/lib/catalog/format";

type Labels = Dictionary["account"];

function Row({
	title,
	note,
	amount,
	action,
}: {
	title: string;
	note: string;
	amount: string;
	action: ReactNode;
}) {
	return (
		<div className="flex items-center gap-4 border-t border-white/10 px-5 py-4">
			<div className="flex-1">
				<h3 className="text-xs font-extrabold uppercase">{title}</h3>
				<p className="text-xs text-muted">{note}</p>
			</div>
			<span className="text-xl">{amount}</span>
			{action}
		</div>
	);
}

const iconLink =
	"flex size-9 items-center justify-center rounded-control border border-white/40";

// Cashback is already part of the wallet balance: its row shows what was
// earned, not a separate pot.
export function BalanceCard({
	t,
	lang,
	balance,
	walletHref,
}: {
	t: Labels;
	lang: string;
	balance: Balance;
	walletHref?: string;
}) {
	const base = `/${lang}/account/balance`;
	return (
		<section className="rounded-control bg-card shadow">
			<div className="flex items-start justify-between gap-4 p-5">
				<div>
					<h2 className="text-xs font-extrabold uppercase">{t.totalBalance}</h2>
					<p className="my-1 text-4xl font-extrabold text-success">
						{formatEur(balance.balanceCents)}
					</p>
					<p className="text-xs text-muted">{t.giftCardNote}</p>
				</div>
				{walletHref && (
					<Link
						href={walletHref}
						className="shrink-0 rounded-control border border-white/40 px-4 py-2 text-xs"
					>
						{t.walletOverview}
					</Link>
				)}
			</div>
			<Row
				title={t.giftCard}
				note={t.redeemLead}
				amount={formatEur(balance.balanceCents)}
				action={
					<Link
						href={`${base}/redeem`}
						aria-label={t.nav.redeem}
						className={iconLink}
					>
						<Gift aria-hidden size={16} />
					</Link>
				}
			/>
			<Row
				title={t.cashbackEarned}
				note={t.cashbackNote}
				amount={formatEur(balance.cashbackCents)}
				action={
					<Link
						href={`${base}/cashback`}
						aria-label={t.nav.cashback}
						className={iconLink}
					>
						<Plus aria-hidden size={16} />
					</Link>
				}
			/>
		</section>
	);
}
