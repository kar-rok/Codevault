"use client";

import { CircleHelp } from "lucide-react";
import { type ReactNode, useId } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { PricedCart } from "@/lib/cart/price";
import { formatEur } from "@/lib/catalog/format";
import { useCartView } from "./CartState";

type SummaryProps = {
	cart: PricedCart;
	/** Null until a payment method is picked: shown as "--". */
	feeCents: number | null;
	labels: Dictionary["checkout"];
	/** Taken off the subtotal by an applied discount code; 0 for none. */
	discountCents?: number;
	/** Call to action, e.g. Proceed to checkout. */
	children?: ReactNode;
};

export function Summary({
	cart: server,
	feeCents,
	labels,
	discountCents = 0,
	children,
}: SummaryProps) {
	const titleId = useId();
	const cart = useCartView(server);
	const total = cart.subtotalCents - discountCents + (feeCents ?? 0);
	return (
		<section aria-labelledby={titleId} className="panel flex flex-col gap-3">
			<h2 id={titleId} className="text-lg font-bold">
				{labels.summary}
			</h2>
			<dl className="flex flex-col gap-2 text-sm">
				<div className="flex justify-between">
					<dt>
						{(cart.count === 1 ? labels.product : labels.products).replace(
							"{count}",
							String(cart.count),
						)}
					</dt>
					<dd className="font-mono tabular-nums">
						{formatEur(cart.subtotalCents)}
					</dd>
				</div>
				{discountCents > 0 && (
					<div className="flex justify-between text-success">
						<dt>{labels.discountLine}</dt>
						<dd className="font-mono tabular-nums">
							−{formatEur(discountCents)}
						</dd>
					</div>
				)}
				<div className="flex justify-between">
					<dt className="flex items-center gap-1">
						{labels.serviceFee}
						<CircleHelp
							aria-label={labels.serviceFeeHelp}
							className="size-3.5 text-muted"
						/>
					</dt>
					<dd className="font-mono tabular-nums">
						{feeCents === null ? "--" : formatEur(feeCents)}
					</dd>
				</div>
				<div className="flex justify-between border-t border-surface-2 pt-2 text-base font-bold">
					<dt>{labels.total}</dt>
					<dd className="font-mono tabular-nums">{formatEur(total)}</dd>
				</div>
			</dl>
			<p className="text-xs font-bold text-success">{labels.cashback}</p>
			{children}
		</section>
	);
}
