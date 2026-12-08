import { BadgeCheck, ShoppingCart } from "lucide-react";
import { useId } from "react";
import { AddToCartButton } from "@/components/cart/AddToCartButton";
import { buttonClasses } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";
import type { OfferView } from "@/lib/catalog/types";

type FeaturedOfferProps = {
	slug: string;
	offer: OfferView;
	/** Offers besides the featured one. */
	moreCount: number;
	/** Cheapest final price across all offers. */
	cheapest: string;
	dict: Dictionary;
};

// Side panel offer, like the reference store's: the top-ranked offer with buy actions.
export function FeaturedOffer({
	slug,
	offer,
	moreCount,
	cheapest,
	dict,
}: FeaturedOfferProps) {
	const labels = dict.product;
	const headingId = useId();
	const soldOut = offer.inStock === 0;
	return (
		<section
			aria-labelledby={headingId}
			className="flex flex-col gap-4 rounded bg-surface-2 p-5"
		>
			<h2
				id={headingId}
				className="text-xs font-bold uppercase tracking-wide text-primary"
			>
				{labels.featured}
			</h2>
			<div className="flex flex-col gap-1">
				{offer.discountPercent > 0 && (
					<p className="flex items-center gap-2 text-sm">
						{/* muted-2: plain muted is too faint on surface-2. */}
						<s className="text-muted-2">{offer.original}</s>
						<span className="font-bold text-success">
							-{offer.discountPercent}%
						</span>
					</p>
				)}
				<p className="font-mono text-4xl font-bold tabular-nums">
					{offer.final}
				</p>
				{soldOut ? (
					<p className="text-sm font-bold text-danger">{labels.outOfStock}</p>
				) : (
					<p className="text-sm font-bold text-success">{labels.cashback}</p>
				)}
				<p className="flex items-center gap-2 text-xs text-muted-2">
					<span>{offer.vendorName}</span>
					{offer.verified && (
						<span className="flex items-center gap-1 font-bold text-success">
							<BadgeCheck aria-hidden="true" className="size-3.5" />
							{labels.verified}
						</span>
					)}
				</p>
			</div>
			<div className="flex gap-2">
				<AddToCartButton
					slug={slug}
					vendor={offer.vendorName}
					mode="buy"
					disabled={soldOut}
					className={buttonClasses("primary", "md", "flex-1")}
				>
					{labels.buy}
				</AddToCartButton>
				<AddToCartButton
					slug={slug}
					vendor={offer.vendorName}
					mode="modal"
					disabled={soldOut}
					labels={dict.card.added}
					aria-label={dict.card.addToCart}
					className={buttonClasses("outline")}
				>
					<ShoppingCart aria-hidden="true" className="size-5" />
				</AddToCartButton>
			</div>
			{moreCount > 0 && (
				<p className="border-t border-bg-1 pt-3 text-center text-sm text-primary">
					{labels.moreOffers
						.replace("{count}", String(moreCount))
						.replace("{price}", cheapest)}
				</p>
			)}
		</section>
	);
}
