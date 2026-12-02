import { Pencil, User } from "lucide-react";
import Link from "next/link";
import { BalanceCard } from "@/components/account/BalanceCard";
import { mockKeys } from "@/lib/account/mock";
import { accountContext, Card, PageHeader } from "./shared";

export default async function AccountOverview({
	params,
}: PageProps<"/[lang]/account">) {
	const { lang, t, user } = await accountContext(params);
	const base = `/${lang}/account`;
	return (
		<>
			<PageHeader section={t.nav.myAccount} title={t.nav.overview} />
			<div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
				<div className="flex flex-col gap-5">
					<Card
						title={t.profile}
						action={
							<Link
								href={`${base}/settings`}
								aria-label={t.edit}
								className="text-muted hover:text-foreground"
							>
								<Pencil aria-hidden size={16} />
							</Link>
						}
					>
						<div className="flex items-center gap-3">
							<span className="flex size-9 items-center justify-center rounded-full bg-surface-2">
								<User aria-hidden size={18} />
							</span>
							<div>
								<p className="text-sm font-bold">{user.username}</p>
								<p className="text-xs text-muted">{user.email}</p>
							</div>
						</div>
					</Card>
					<BalanceCard t={t} walletHref={`${base}/balance`} />
				</div>
				<Card title={t.latestPurchases} className="self-start">
					{/* TODO(keys): real covers once keys are delivered. */}
					<ul className="mb-5 grid grid-cols-3 gap-3">
						{mockKeys.map((k) => (
							<li
								key={k.orderId}
								className="flex aspect-[3/4] items-end rounded-control bg-surface-2 p-2 text-[0.65rem] font-bold leading-tight"
							>
								{k.product}
							</li>
						))}
					</ul>
					<Link
						href={`${base}/keys`}
						className="block rounded-control border border-white/40 px-4 py-2 text-center text-xs"
					>
						{t.viewKeys}
					</Link>
				</Card>
			</div>
		</>
	);
}
