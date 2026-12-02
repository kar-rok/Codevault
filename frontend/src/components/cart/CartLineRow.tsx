import { Heart, Minus, Plus, Trash2 } from "lucide-react";
import { removeFromCart, updateQty } from "@/app/actions/cart";
import type { Dictionary } from "@/i18n/dictionaries";
import { MAX_QTY } from "@/lib/cart/line";
import type { PricedLine } from "@/lib/cart/price";
import { formatEur } from "@/lib/catalog/format";
import { productHref } from "@/lib/routes";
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

// One cart line with server-action quantity controls.
export function CartLineRow({
	line,
	lang,
	dict,
	compact,
	notice,
}: CartLineRowProps) {
	const c = dict.checkout;
	const { slug, vendor, qty } = line;
	return (
		<li className="flex gap-4 border-b border-surface-2 py-4 last:border-b-0">
			<LineThumb className={compact ? "size-12" : "size-20"} />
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
					<form action={updateQty.bind(null, slug, vendor, qty - 1)}>
						<button
							type="submit"
							aria-label={c.decrease}
							disabled={qty <= 1}
							className={iconButton}
						>
							<Minus aria-hidden="true" className="size-4" />
						</button>
					</form>
					<span className="w-6 text-center font-mono tabular-nums">{qty}</span>
					<form action={updateQty.bind(null, slug, vendor, qty + 1)}>
						<button
							type="submit"
							aria-label={c.increase}
							disabled={qty >= MAX_QTY}
							className={iconButton}
						>
							<Plus aria-hidden="true" className="size-4" />
						</button>
					</form>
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
					<form action={removeFromCart.bind(null, slug, vendor)}>
						<button type="submit" aria-label={c.remove} className={iconButton}>
							<Trash2 aria-hidden="true" className="size-4" />
						</button>
					</form>
				</div>
			</div>
		</li>
	);
}
