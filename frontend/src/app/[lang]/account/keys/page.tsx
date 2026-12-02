import Link from "next/link";
import { mockKeys } from "@/lib/account/mock";
import { formatEur } from "@/lib/catalog/format";
import { listOrders } from "@/lib/orders/backend";
import { accountContext, PageHeader, td, th } from "../shared";

export default async function KeysPage({
	params,
}: PageProps<"/[lang]/account/keys">) {
	const { t, lang, user } = await accountContext(params);
	const keys = (await listOrders(user.username)).flatMap((o) =>
		o.keys.map((k) => ({
			...k,
			orderId: o.id,
			date: o.createdAt.slice(0, 10),
		})),
	);
	return (
		<>
			<PageHeader section={t.nav.myAccount} title={t.nav.keys} />
			<input
				type="search"
				aria-label={t.searchKeys}
				placeholder={t.searchKeys}
				className="mb-4 h-9 w-72 rounded-control border border-white/30 bg-card px-3 text-sm"
			/>
			<div className="overflow-x-auto rounded-control bg-card">
				<table className="w-full min-w-[44rem]">
					<thead className="bg-surface-2/40">
						<tr>
							<th className={th}>{t.col.date}</th>
							<th className={th}>{t.col.orderId}</th>
							<th className={th}>{t.col.product}</th>
							<th className={th}>{t.col.vendor}</th>
							<th className={`${th} text-right`}>{t.col.price}</th>
							<th className={th}>
								<span className="sr-only">{t.viewKey}</span>
							</th>
						</tr>
					</thead>
					<tbody>
						{keys.map((k) => (
							<tr key={k.id} className="border-t border-white/10">
								<td className={td}>{k.date}</td>
								<td className={`${td} font-mono text-xs`}>{k.orderId}</td>
								<td className={td}>{k.productName}</td>
								<td className={td}>{k.vendor}</td>
								<td className={`${td} text-right font-bold`}>
									{formatEur(k.unitCents)}
								</td>
								<td className={`${td} text-right`}>
									<Link
										href={`/${lang}/checkout/complete/${k.orderId}`}
										className="font-bold text-primary hover:underline"
									>
										{t.viewKey}
									</Link>
								</td>
							</tr>
						))}
						{mockKeys.map((k) => (
							<tr key={k.id} className="border-t border-white/10">
								<td className={td}>{k.date}</td>
								<td className={`${td} font-mono text-xs`}>{k.orderId}</td>
								<td className={td}>{k.product}</td>
								<td className={td}>{k.vendor}</td>
								<td className={`${td} text-right font-bold`}>{k.price}</td>
								<td className={`${td} text-right`}>
									<Link
										href={`/${lang}/checkout/complete/${k.orderId}`}
										className="font-bold text-primary hover:underline"
									>
										{t.viewKey}
									</Link>
								</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</>
	);
}
