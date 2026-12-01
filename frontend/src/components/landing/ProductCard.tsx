import { Button } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";
import type { ProductView } from "@/lib/catalog/types";
import { PlatformStrip } from "./PlatformStrip";

type ProductCardProps = {
	product: ProductView;
	labels: Dictionary["card"];
	platformLabel: string;
};

// On pointer devices the info panel slides up over the image to reveal the
// actions; hidden actions take no space (negative margin + clipping). Touch
// devices show the actions permanently.
export function ProductCard({
	product,
	labels,
	platformLabel,
}: ProductCardProps) {
	return (
		<article className="group flex h-full flex-col overflow-hidden rounded border border-success bg-card [--actions-h:5.75rem]">
			<div
				data-skeleton
				aria-hidden="true"
				className="h-[150px] shrink-0 bg-surface-2"
			/>
			<div
				data-panel
				className="relative flex-1 bg-card transition-transform duration-300 can-hover:mb-[calc(-1*var(--actions-h))] can-hover:group-hover:-translate-y-[var(--actions-h)] can-hover:group-focus-within:-translate-y-[var(--actions-h)]"
			>
				<div className="absolute inset-x-0 bottom-full">
					<PlatformStrip platform={product.platform} label={platformLabel} />
				</div>
				<div className="flex flex-col gap-1.5 p-3">
					<h3 className="line-clamp-2 min-h-[2lh] text-sm font-bold leading-snug">
						{product.name}
					</h3>
					<p
						className={`text-xs font-bold ${product.compatible ? "text-success" : "text-danger"}`}
					>
						{product.compatible ? product.regionLabel : labels.incompatible}
					</p>
					<p className="flex min-h-[1lh] items-center gap-2 text-xs">
						{product.discountPercent > 0 && (
							<>
								<s className="text-muted">{product.original}</s>
								<span className="font-bold text-success">
									-{product.discountPercent}%
								</span>
							</>
						)}
					</p>
					<p className="font-mono text-2xl font-bold tabular-nums leading-none">
						{product.final}
					</p>
					<p className="text-xs font-bold text-success">{labels.cashback}</p>
				</div>
				<div className="flex h-[var(--actions-h)] flex-col gap-2 px-3 pb-3 transition-opacity can-hover:opacity-0 can-hover:group-hover:opacity-100 can-hover:group-focus-within:opacity-100">
					<Button size="sm">{labels.addToCart}</Button>
					<Button size="sm" variant="outline">
						{labels.viewOffers}
					</Button>
				</div>
			</div>
		</article>
	);
}
