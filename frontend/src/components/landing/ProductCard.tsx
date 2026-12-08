import Link from "next/link";
import { AddToCartButton } from "@/components/cart/AddToCartButton";
import { buttonClasses } from "@/components/ui/Button";
import { CoverImage } from "@/components/ui/CoverImage";
import type { Dictionary } from "@/i18n/dictionaries";
import type { ProductView } from "@/lib/catalog/types";
import { PlatformStrip } from "./PlatformStrip";

type ProductCardProps = {
	product: ProductView;
	labels: Dictionary["card"];
	platformLabel: string;
	/** Product page URL. */
	href: string;
	/** 2 where the cards sit straight under the page's h1; 3 under a row's h2. */
	headingLevel?: 2 | 3;
};

// On pointer devices the info panel slides up over the image to reveal the
// actions; hidden actions take no space (negative margin + clipping). Touch
// devices show the actions permanently.
export function ProductCard({
	product,
	labels,
	platformLabel,
	href,
	headingLevel = 3,
}: ProductCardProps) {
	const Title = headingLevel === 2 ? "h2" : "h3";
	const soldOut = product.inStock === false;
	return (
		<article className="group flex h-full flex-col overflow-hidden rounded border border-success bg-card [--actions-h:5.75rem]">
			<Link
				href={href}
				data-skeleton
				aria-hidden="true"
				tabIndex={-1}
				className="block h-[150px] shrink-0 bg-surface-2"
			>
				<CoverImage
					imageKey={product.imageKey}
					name={product.name}
					className="size-full"
				/>
			</Link>
			<div
				data-panel
				className="relative flex-1 bg-card transition-transform duration-300 can-hover:mb-[calc(-1*var(--actions-h))] can-hover:group-hover:-translate-y-[var(--actions-h)] can-hover:group-focus-within:-translate-y-[var(--actions-h)]"
			>
				{/* Sits over the cover; clicks fall through to the cover link. */}
				<div
					data-platform-strip
					className="pointer-events-none absolute inset-x-0 bottom-full"
				>
					<PlatformStrip platform={product.platform} label={platformLabel} />
				</div>
				<div className="flex flex-col gap-1.5 p-3">
					<Title className="line-clamp-2 min-h-[2lh] text-sm font-bold leading-snug">
						<Link href={href} className="before:absolute before:inset-0">
							{product.name}
						</Link>
					</Title>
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
					<p className="flex items-baseline gap-1.5 leading-none">
						<span className="text-xs text-muted">{labels.from}</span>
						<span className="font-mono text-2xl font-bold tabular-nums">
							{product.final}
						</span>
					</p>
					<p className="text-xs font-bold text-success">{labels.cashback}</p>
				</div>
				<div
					data-actions
					className="pointer-events-none relative z-10 flex h-[var(--actions-h)] flex-col gap-2 px-3 pb-3 transition-opacity can-hover:opacity-0 can-hover:group-hover:opacity-100 can-hover:group-focus-within:opacity-100"
				>
					<AddToCartButton
						slug={product.slug}
						vendor={null}
						mode="modal"
						disabled={soldOut}
						labels={labels.added}
						className={buttonClasses("primary", "sm", "pointer-events-auto")}
					>
						{soldOut ? labels.outOfStock : labels.addToCart}
					</AddToCartButton>
					<Link
						href={href}
						className={buttonClasses("outline", "sm", "pointer-events-auto")}
					>
						{labels.viewOffers}
					</Link>
				</div>
			</div>
		</article>
	);
}
