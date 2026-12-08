"use client";

import { Heart, Minus, Plus, Trash2 } from "lucide-react";
import { type ReactNode, startTransition } from "react";
import { removeFromCart, updateQty } from "@/app/actions/cart";
import type { Dictionary } from "@/i18n/dictionaries";
import { MAX_QTY } from "@/lib/cart/line";
import type { PricedLine } from "@/lib/cart/price";
import { formatEur } from "@/lib/catalog/format";
import { productHref } from "@/lib/routes";
import { useCartLine, useCartState } from "./CartState";
import { LineNotes } from "./LineNotes";
import { LineThumb } from "./LineThumb";

type CartLineRowProps = {
	line: PricedLine;
	lang: string;
	dict: Dictionary;
	/** Compact rows (payment summary) hide wishlist and cashback. */
	compact?: boolean;
	/** Red stock message, e.g. "Only 1 left". */
	notice?: string;
};

const iconButton =
	"flex size-8 items-center justify-center rounded-control text-muted-2 hover:text-foreground disabled:opacity-40";

type ActionButtonProps = {
	onPress: () => void;
	label: string;
	disabled?: boolean;
	children: ReactNode;
};

// type="button": rows also sit inside the payment form and must not submit it.
function ActionButton({
	onPress,
	label,
	disabled,
	children,
}: ActionButtonProps) {
	return (
		<button
			type="button"
			aria-label={label}
			disabled={disabled}
			onClick={onPress}
			className={iconButton}
		>
			{children}
		</button>
	);
}

// Changes show at once through CartState; outside one (isolated renders)
// the action just runs.
function useLineActions(slug: string, vendor: string) {
	const cart = useCartState();
	return {
		setQty: (qty: number) =>
			cart
				? cart.setQty(slug, vendor, qty)
				: startTransition(async () => {
						await updateQty(slug, vendor, qty);
					}),
		remove: () =>
			cart
				? cart.remove(slug, vendor)
				: startTransition(async () => {
						await removeFromCart(slug, vendor);
					}),
	};
}

// One cart line with quantity controls; gone at once when removed.
export function CartLineRow({
	line: server,
	lang,
	dict,
	compact,
	notice,
}: CartLineRowProps) {
	const c = dict.checkout;
	const line = useCartLine(server);
	const { setQty, remove } = useLineActions(server.slug, server.vendor);
	if (!line) return null;
	const { slug, vendor, qty } = line;
	return (
		<li className="flex gap-4 border-b border-surface-2 py-4 last:border-b-0">
			<LineThumb
				imageKey={line.imageKey}
				className={compact ? "size-12" : "size-20"}
			/>
			<div className="flex min-w-0 flex-1 flex-col gap-1">
				<p className="text-xs text-muted">
					{dict.cart.soldBy.replace("{vendor}", vendor)}
				</p>
				<a
					href={productHref(lang, slug)}
					className="truncate font-bold hover:text-primary"
				>
					{line.name}
				</a>
				{!compact && <p className="text-xs text-muted">{c.digital}</p>}
				<LineNotes line={line} labels={dict.cart} />
				{notice && <p className="text-xs font-bold text-danger">{notice}</p>}
				<div className="mt-1 flex items-center gap-1">
					<ActionButton
						onPress={() => setQty(qty - 1)}
						label={c.decrease}
						disabled={qty <= 1}
					>
						<Minus aria-hidden="true" className="size-4" />
					</ActionButton>
					<span className="w-6 text-center font-mono tabular-nums">{qty}</span>
					<ActionButton
						onPress={() => setQty(qty + 1)}
						label={c.increase}
						disabled={qty >= MAX_QTY}
					>
						<Plus aria-hidden="true" className="size-4" />
					</ActionButton>
				</div>
			</div>
			<div className="flex flex-col items-end justify-between gap-2">
				{line.available && (
					<p className="font-mono font-bold tabular-nums">
						{formatEur(line.lineCents)}
					</p>
				)}
				{!compact && line.available && (
					<p className="text-xs font-bold text-success">{c.cashback}</p>
				)}
				<div className="flex items-center">
					{!compact && (
						// TODO(wishlist): wire once wishlists exist.
						<button
							type="button"
							aria-label={c.wishlist}
							className={iconButton}
						>
							<Heart aria-hidden="true" className="size-4" />
						</button>
					)}
					<ActionButton onPress={remove} label={c.remove}>
						<Trash2 aria-hidden="true" className="size-4" />
					</ActionButton>
				</div>
			</div>
		</li>
	);
}
