import Link from "next/link";
import { Carousel } from "@/components/carousel/Carousel";
import { buttonClasses } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";
import type { BrandView, ProductView } from "@/lib/catalog/types";
import { productHref } from "@/lib/routes";
import { BrandTile } from "./BrandTile";
import { ProductCard } from "./ProductCard";
import { SectionBand } from "./SectionBand";

type ProductRowProps = {
	title: string;
	tone: 1 | 2;
	showAllHref: string;
	dict: Dictionary;
	lang: string;
} & (
	| { kind: "product"; products: ProductView[] }
	| { kind: "brand"; brands: BrandView[] }
);

// ~2.2 cards per view on phones (next card peeks), fixed ~204px on tablet
// (4 at 932px like the reference store), 5 across the 75rem container on desktop.
const itemWidths =
	"basis-[calc((100%-1.25rem)/2.2)] md:basis-[12.75rem] desk:basis-[calc((100%-4*1.25rem)/5)]";

export function ProductRow(props: ProductRowProps) {
	const { title, tone, showAllHref, dict, lang } = props;
	return (
		<SectionBand tone={tone} title={title}>
			<Carousel
				variant="row"
				labels={dict.carousel}
				label={title}
				itemClassName={itemWidths}
			>
				{props.kind === "brand"
					? props.brands.map((brand) => (
							<BrandTile key={brand.slug} brand={brand} lang={lang} />
						))
					: props.products.map((product) => (
							<ProductCard
								key={product.slug}
								product={product}
								labels={dict.card}
								platformLabel={dict.platforms[product.platform]}
								href={productHref(lang, product.slug)}
							/>
						))}
			</Carousel>
			<div className="mt-6 flex justify-center">
				<Link href={showAllHref} className={buttonClasses("outline")}>
					{dict.home.showAll}
				</Link>
			</div>
		</SectionBand>
	);
}
