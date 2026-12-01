import Link from "next/link";
import { Carousel } from "@/components/carousel/Carousel";
import { buttonClasses } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";
import type { MockProduct } from "@/lib/mock/landing";
import { BrandTile } from "./BrandTile";
import { ProductCard } from "./ProductCard";
import { SectionBand } from "./SectionBand";

type ProductRowProps = {
	title: string;
	tone: 1 | 2;
	kind: "product" | "brand";
	showAllHref: string;
	products: MockProduct[];
	dict: Dictionary;
};

// ~2.2 cards per view on phones (next card peeks), fixed ~204px on tablet
// (4 at 932px like Codevault), 5 across the 75rem container on desktop.
const itemWidths =
	"basis-[calc((100%-1.25rem)/2.2)] md:basis-[12.75rem] desk:basis-[calc((100%-4*1.25rem)/5)]";

export function ProductRow({
	title,
	tone,
	kind,
	showAllHref,
	products,
	dict,
}: ProductRowProps) {
	return (
		<SectionBand tone={tone} title={title}>
			<Carousel
				variant="row"
				labels={dict.carousel}
				label={title}
				itemClassName={itemWidths}
			>
				{products.map((product) =>
					kind === "brand" ? (
						<BrandTile key={product.id} />
					) : (
						<ProductCard
							key={product.id}
							product={product}
							labels={dict.card}
							platformLabel={dict.platforms[product.platform]}
						/>
					),
				)}
			</Carousel>
			<div className="mt-6 flex justify-center">
				<Link href={showAllHref} className={buttonClasses("outline")}>
					{dict.home.showAll}
				</Link>
			</div>
		</SectionBand>
	);
}
