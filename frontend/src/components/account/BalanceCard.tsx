import { Plus, RefreshCw } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Dictionary } from "@/i18n/dictionaries";

type Labels = Dictionary["account"];

// TODO(balance): real wallet. Everything is €0.00 for now.
const ZERO = "€0.00";

function Row({
	title,
	note,
	icon,
	label,
}: {
	title: string;
	note: string;
	icon: ReactNode;
	label: string;
}) {
	return (
		<div className="flex items-center gap-4 border-t border-white/10 px-5 py-4">
			<div className="flex-1">
				<h3 className="text-xs font-extrabold uppercase">{title}</h3>
				<p className="text-xs text-muted">{note}</p>
			</div>
			<span className="text-xl">{ZERO}</span>
			<button
				type="button"
				disabled
				aria-label={label}
				className="flex size-9 items-center justify-center rounded-control border border-white/40 disabled:opacity-50"
			>
				{icon}
			</button>
		</div>
	);
}

export function BalanceCard({
	t,
	walletHref,
}: {
	t: Labels;
	walletHref?: string;
}) {
	return (
		<section className="rounded-control bg-card shadow">
			<div className="flex items-start justify-between gap-4 p-5">
				<div>
					<h2 className="text-xs font-extrabold uppercase">{t.totalBalance}</h2>
					<p className="my-1 text-4xl font-extrabold text-success">{ZERO}</p>
					<p className="text-xs text-muted">{t.totalBalanceNote}</p>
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
				note={t.giftCardNote}
				label={t.topUp}
				icon={<Plus aria-hidden size={18} />}
			/>
			<Row
				title={t.bonus}
				note={t.bonusNote}
				label={t.transfer}
				icon={<RefreshCw aria-hidden size={16} />}
			/>
		</section>
	);
}
