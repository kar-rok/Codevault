import { Eye, Heart } from "lucide-react";
import { CoverImage } from "@/components/ui/CoverImage";
import type { Dictionary } from "@/i18n/dictionaries";
import type { ProductDetailView } from "@/lib/catalog/types";
import { ProductFacts, type Viewer } from "./ProductFacts";

type ProductHeroProps = {
	product: ProductDetailView;
	dict: Dictionary;
	viewer: Viewer;
};

export function ProductHero({ product, dict, viewer }: ProductHeroProps) {
	const labels = dict.product;
	return (
		<div className="flex flex-col gap-5 md:flex-row">
			<CoverImage
				imageKey={product.imageKey}
				name={product.name}
				decorative
				className="aspect-[3/4] h-auto w-40 rounded md:w-56"
			/>
			<div className="flex flex-1 flex-col gap-4">
				<h1 className="text-2xl font-extrabold md:text-[2rem]">
					{product.name}
				</h1>
				<p className="flex flex-wrap gap-4 text-xs text-muted">
					<span className="flex items-center gap-1">
						<Eye aria-hidden="true" className="size-3.5" />
						{labels.watchers}
					</span>
					<span className="flex items-center gap-1">
						<Heart aria-hidden="true" className="size-3.5" />
						{labels.wishlisted}
					</span>
				</p>
				<ProductFacts product={product} dict={dict} viewer={viewer} />
			</div>
		</div>
	);
}
