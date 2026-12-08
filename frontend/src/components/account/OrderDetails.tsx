import Link from "next/link";
import type { ReactNode } from "react";
import { CoverImage } from "@/components/ui/CoverImage";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatEur } from "@/lib/catalog/format";
import type { OrderView } from "@/lib/orders/backend";
import {
	type DeliveryStatus,
	formatDateTime,
	methodLabel,
	type ProductRow,
	paymentHeadline,
	productRows,
} from "@/lib/orders/details";

type Labels = Dictionary["account"];
type OrderLabels = Labels["order"];

type OrderDetailsProps = { order: OrderView; lang: string; t: Labels };

const STATUS_TONE: Record<DeliveryStatus, string> = {
	delivered: "text-success",
	returned: "text-muted-2",
	incomplete: "text-danger",
	not_delivered: "text-danger",
};

// Shows no key codes: those stay behind the keys library's reveal.
export function OrderDetails({ order, lang, t }: OrderDetailsProps) {
	const o = t.order;
	return (
		<>
			<OrderHeader order={order} lang={lang} t={t} />
			<div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
				<Panel id="order-products" title={o.products}>
					<ul className="flex flex-col">
						{productRows(order).map((row) => (
							<ProductLine
								key={row.key}
								row={row}
								keysHref={`/${lang}/account/keys`}
								o={o}
							/>
						))}
					</ul>
				</Panel>
				<div className="flex flex-col gap-5">
					<Panel id="order-payment" title={o.payment}>
						<PaymentDetails order={order} lang={lang} o={o} />
					</Panel>
					<Panel id="order-summary" title={o.summary}>
						<OrderSummary order={order} o={o} />
					</Panel>
				</div>
			</div>
		</>
	);
}

function OrderHeader({ order, lang, t }: OrderDetailsProps) {
	return (
		<header className="mb-6">
			<nav aria-label="Breadcrumb" className="mb-3 text-xs text-muted">
				<ol className="flex gap-1">
					<li>
						<Link
							href={`/${lang}/account/orders`}
							className="hover:text-foreground hover:underline"
						>
							{t.nav.orders}
						</Link>
					</li>
					<li aria-hidden="true">›</li>
					<li aria-current="page">{t.order.breadcrumb}</li>
				</ol>
			</nav>
			<h1 className="text-lg font-extrabold uppercase tracking-wide">
				{/* The id stays as typed: upper-casing it would show an id that does not exist. */}
				{t.order.title.split("{id}")[0]}
				<span className="font-mono normal-case">{order.id}</span>
				{t.order.title.split("{id}")[1]}
			</h1>
			<p className="mt-1 text-sm text-muted">
				{t.order.placed.replace(
					"{date}",
					formatDateTime(order.createdAt, lang),
				)}
			</p>
		</header>
	);
}

function Panel({
	id,
	title,
	children,
}: {
	id: string;
	title: string;
	children: ReactNode;
}) {
	return (
		<section
			aria-labelledby={id}
			className="rounded-control bg-card p-5 shadow"
		>
			<h2
				id={id}
				className="mb-4 text-xs font-extrabold uppercase tracking-wide"
			>
				{title}
			</h2>
			{children}
		</section>
	);
}

function ProductLine({
	row,
	keysHref,
	o,
}: {
	row: ProductRow;
	keysHref: string;
	o: OrderLabels;
}) {
	return (
		<li className="flex gap-4 border-t border-white/10 py-4 first:border-t-0 first:pt-0 last:pb-0">
			<CoverImage
				imageKey={row.imageKey}
				name={row.name}
				decorative
				className="h-20 w-15 rounded-control"
			/>
			<div className="flex min-w-0 flex-1 flex-col gap-1">
				<p className="text-sm font-bold">{row.name}</p>
				<p className="text-xs text-muted">
					{o.seller.replace("{vendor}", row.vendor)}
				</p>
				{row.qty > 1 && (
					<p className="text-xs text-muted">
						{o.qty.replace("{qty}", String(row.qty))}
					</p>
				)}
				<p className={`text-xs font-bold uppercase ${STATUS_TONE[row.status]}`}>
					{o.delivery[row.status]}
				</p>
				{row.status === "returned" && (
					<p className="text-xs text-muted">{refundLine(row, o)}</p>
				)}
				{row.status === "delivered" && (
					<Link
						href={keysHref}
						className="text-xs font-bold text-primary hover:underline"
					>
						{o.viewInKeys}
					</Link>
				)}
			</div>
			<p className="text-sm font-bold">{formatEur(row.unitCents)}</p>
		</li>
	);
}

function refundLine(row: ProductRow, o: OrderLabels): string {
	if (row.refundCents <= 0) return o.noRefund;
	const amount = formatEur(row.refundCents);
	return (row.refundOwed ? o.refundOwed : o.refunded).replace(
		"{amount}",
		amount,
	);
}

function paymentNote(order: OrderView, o: OrderLabels): string | null {
	switch (paymentHeadline(order)) {
		case "incomplete":
			return o.incompleteNote;
		case "failed":
			return order.declineReason
				? o.reason[order.declineReason]
				: o.failedGeneric;
		case "refunded":
			return order.declineReason
				? o.reason[order.declineReason]
				: o.refundedGeneric;
		default:
			return null;
	}
}

function PaymentDetails({
	order,
	lang,
	o,
}: {
	order: OrderView;
	lang: string;
	o: OrderLabels;
}) {
	const headline = paymentHeadline(order);
	const note = paymentNote(order, o);
	return (
		<>
			<p
				className={`text-sm font-bold uppercase ${headline === "paid" ? "text-success" : "text-danger"}`}
			>
				{o.headline[headline]}
			</p>
			{note && <p className="mt-1 text-sm text-muted">{note}</p>}
			<dl className="mt-4 flex flex-col gap-2 text-sm">
				<Line term={o.method}>{methodLabel(order.method)}</Line>
				{order.paidAt && (
					<Line term={o.paidAt}>{formatDateTime(order.paidAt, lang)}</Line>
				)}
			</dl>
		</>
	);
}

function OrderSummary({ order, o }: { order: OrderView; o: OrderLabels }) {
	return (
		<dl className="flex flex-col gap-2 text-sm">
			<Line term={o.subtotal}>{formatEur(order.subtotalCents)}</Line>
			{order.discountCents > 0 && (
				<Line
					term={o.discount.replace("{code}", order.discountCode)}
					className="text-success"
				>
					−{formatEur(order.discountCents)}
				</Line>
			)}
			<Line term={o.fee}>{formatEur(order.feeCents)}</Line>
			<Line
				term={o.total}
				className="border-t border-white/10 pt-2 text-base font-bold"
			>
				{formatEur(order.totalCents)}
			</Line>
		</dl>
	);
}

function Line({
	term,
	className = "",
	children,
}: {
	term: string;
	className?: string;
	children: ReactNode;
}) {
	return (
		<div className={`flex justify-between gap-4 ${className}`}>
			<dt className="text-muted">{term}</dt>
			<dd className="text-right font-mono tabular-nums">{children}</dd>
		</div>
	);
}
