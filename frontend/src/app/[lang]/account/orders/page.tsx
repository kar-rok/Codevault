import Link from "next/link";
import { formatEur } from "@/lib/catalog/format";
import { listOrders, type OrderView } from "@/lib/orders/backend";
import { methodLabel } from "@/lib/orders/details";
import {
	filterOrders,
	MAX_QUERY_LENGTH,
	normalizeQuery,
} from "@/lib/orders/filter";
import { accountContext, PageHeader, td, th } from "../shared";

// What the returned keys actually gave back (see refundFor in the backend);
// undefined when no key was returned.
function refundedCents(o: OrderView): number | undefined {
	const returned = o.keys.filter((k) => k.state === "refunded");
	if (returned.length === 0) return undefined;
	return returned
		.filter((k) => !k.refundOwed)
		.reduce((sum, k) => sum + k.refundCents, 0);
}

type OrderRow = {
	id: string;
	date: string;
	status: "fulfilled" | "incomplete" | "declined" | "refunded";
	/** Set when keys of the order were returned. */
	refundedCents?: number;
	/** Set when a discount code was applied. */
	discount?: { code: string; cents: number };
	title: string;
	payment: string;
	total: string;
};

function toRow(o: OrderView): OrderRow {
	return {
		id: o.id,
		date: o.createdAt.slice(0, 16).replace("T", " "),
		// Paid through Stripe but the keys were gone, so it was refunded.
		status: o.status === "paid_unfulfilled" ? "refunded" : o.status,
		title: o.items.map((l) => l.name).join(", "),
		payment: methodLabel(o.method),
		total: formatEur(o.totalCents),
		refundedCents: refundedCents(o),
		discount:
			o.discountCents > 0
				? { code: o.discountCode, cents: o.discountCents }
				: undefined,
	};
}

// The list is the session user's, loaded in full, so search filters it here:
// no query reaches the backend.
export default async function OrdersPage({
	params,
	searchParams,
}: PageProps<"/[lang]/account/orders">) {
	const { t, lang } = await accountContext(params);
	const base = `/${lang}/account/orders`;
	const q = normalizeQuery((await searchParams).q);
	const orders = filterOrders(await listOrders(), q).map(toRow);
	return (
		<>
			<PageHeader section={t.nav.myAccount} title={t.nav.orders} />
			<div className="mb-4 flex flex-wrap items-center gap-4">
				<form method="get" action={base}>
					<input
						type="search"
						name="q"
						defaultValue={q}
						maxLength={MAX_QUERY_LENGTH}
						aria-label={t.searchOrders}
						placeholder={t.searchOrders}
						className="h-9 w-72 max-w-full rounded-control border border-white/30 bg-card px-3 text-sm"
					/>
				</form>
				<Link
					href={base}
					className="text-sm text-muted-2 hover:text-foreground"
				>
					{t.resetFilters}
				</Link>
			</div>
			{/* relative: holds the sr-only header cell, which would escape the scroller. */}
			<div className="relative overflow-x-auto rounded-control bg-card">
				<table className="w-full min-w-[48rem]">
					<thead className="bg-surface-2/40">
						<tr>
							<th className={th}>{t.col.date}</th>
							<th className={th}>{t.col.status}</th>
							<th className={th}>{t.col.title}</th>
							<th className={th}>{t.col.orderId}</th>
							<th className={th}>{t.col.payment}</th>
							<th className={`${th} text-right`}>{t.col.total}</th>
							<th className={th}>
								<span className="sr-only">{t.details}</span>
							</th>
						</tr>
					</thead>
					<tbody>
						{orders.map((o) => (
							<tr key={o.id} className="border-t border-white/10">
								<td className={td}>{o.date}</td>
								<td
									className={`${td} text-xs font-bold uppercase ${o.status === "fulfilled" ? "text-success" : "text-danger"}`}
								>
									{t.status[o.status]}
								</td>
								<td className={td}>
									{o.title}
									{o.discount && (
										<p className="text-xs text-muted">
											{t.discountNote
												.replace("{code}", o.discount.code)
												.replace("{amount}", formatEur(o.discount.cents))}
										</p>
									)}
									{o.refundedCents !== undefined && (
										<p className="text-xs font-bold text-success">
											{o.refundedCents > 0
												? t.returned.replace(
														"{amount}",
														formatEur(o.refundedCents),
													)
												: t.returnedNoRefund}
										</p>
									)}
								</td>
								<td className={`${td} font-mono text-xs`}>{o.id}</td>
								<td className={td}>{o.payment}</td>
								<td className={`${td} text-right font-bold`}>{o.total}</td>
								<td className={`${td} text-right`}>
									<Link
										href={`/${lang}/account/orders/${o.id}`}
										aria-label={t.detailsFor.replace("{id}", o.id)}
										className="font-bold text-primary hover:underline"
									>
										{t.details}
									</Link>
								</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
			{q && orders.length === 0 && (
				<p role="status" className="mt-4 text-sm text-muted">
					{t.noOrdersMatch}
				</p>
			)}
		</>
	);
}
