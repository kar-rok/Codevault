import { Pencil, User } from "lucide-react";
import Link from "next/link";
import { BalanceCard } from "@/components/account/BalanceCard";
import { CoverImage } from "@/components/ui/CoverImage";
import { getBalance } from "@/lib/account/wallet";
import { listKeys } from "@/lib/orders/backend";
import { accountContext, Card, PageHeader } from "./shared";

const LATEST_PURCHASES = 3;

export default async function AccountOverview({
	params,
}: PageProps<"/[lang]/account">) {
	const { lang, t, user } = await accountContext(params);
	const base = `/${lang}/account`;
	const [balance, keys] = await Promise.all([getBalance(), listKeys()]);
	const latest = keys.slice(0, LATEST_PURCHASES);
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
								<p className="text-sm font-bold">{user.name}</p>
								<p className="text-xs text-muted">{user.email}</p>
							</div>
						</div>
					</Card>
					<BalanceCard
						t={t}
						lang={lang}
						balance={balance}
						walletHref={`${base}/balance`}
					/>
				</div>
				<Card title={t.latestPurchases} className="self-start">
					<ul
						aria-label={t.latestPurchases}
						className="mb-5 grid grid-cols-3 gap-3"
					>
						{latest.map((k) => (
							<li
								key={k.id}
								className="relative flex aspect-[3/4] items-end overflow-hidden rounded-control bg-surface-2 p-2 text-[0.65rem] font-bold leading-tight"
							>
								{k.imageKey && (
									<CoverImage
										imageKey={k.imageKey}
										name={k.productName}
										decorative
										className="absolute inset-0 size-full"
									/>
								)}
								<span className="relative">{k.productName}</span>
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
