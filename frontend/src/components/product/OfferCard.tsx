import { BadgeCheck, Star } from "lucide-react";
import { AddToCartButton } from "@/components/cart/AddToCartButton";
import { buttonClasses } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";
import type { OfferView } from "@/lib/catalog/types";

type OfferCardProps = {
	slug: string;
	offer: OfferView;
	labels: Dictionary["product"];
	/** Recommended offers get a larger price. */
	featured?: boolean;
};

export function OfferCard({
	slug,
	offer,
	labels,
	featured = false,
}: OfferCardProps) {
	const soldOut = offer.inStock === 0;
	return (
		<article className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded border border-surface-2 bg-card p-4">
			<div className="flex min-w-0 flex-col gap-1">
				<p className="truncate font-bold">{offer.vendorName}</p>
				<p className="flex items-center gap-2 text-xs text-muted">
					<span className="flex items-center gap-1" title={labels.rating}>
						<Star aria-hidden="true" className="size-3.5 text-primary" />
						<span>{offer.rating}</span>
					</span>
					{offer.verified && (
						<span className="flex items-center gap-1 font-bold text-success">
							<BadgeCheck aria-hidden="true" className="size-3.5" />
							<span>{labels.verified}</span>
						</span>
					)}
				</p>
			</div>
			<div className="ml-auto flex shrink-0 items-center gap-4">
				<div className="flex flex-col items-end">
					{offer.discountPercent > 0 && (
						<p className="flex items-center gap-2 text-xs">
							<s className="text-muted">{offer.original}</s>
							<span className="font-bold text-success">
								-{offer.discountPercent}%
							</span>
						</p>
					)}
					{soldOut && (
						<p className="text-xs font-bold text-danger">{labels.outOfStock}</p>
					)}
					<p
						className={`font-mono font-bold tabular-nums ${featured ? "text-2xl" : "text-lg"}`}
					>
						{offer.final}
					</p>
				</div>
				<AddToCartButton
					slug={slug}
					vendor={offer.vendorName}
					mode="buy"
					disabled={soldOut}
					className={buttonClasses("primary", "sm")}
				>
					{labels.buy}
				</AddToCartButton>
			</div>
		</article>
	);
}
