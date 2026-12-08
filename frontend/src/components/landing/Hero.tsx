import Link from "next/link";
import { buttonClasses } from "@/components/ui/Button";
import { CoverImage } from "@/components/ui/CoverImage";
import type { Dictionary } from "@/i18n/dictionaries";
import type { ProductView } from "@/lib/catalog/types";
import { productHref } from "@/lib/routes";

type HeroProps = {
	products: ProductView[];
	lang: string;
	dict: Dictionary;
};

const TILES = 3;

// Landing hero: a wide banner for the first product with a cover, then tall
// cover tiles for the next three. Phones (and narrow windows) stack the tiles
// in a scroll row under the banner. Nothing without a cover to show.
export function Hero({ products, lang, dict }: HeroProps) {
	const [banner, ...rest] = products.filter((p) => p.imageKey);
	if (!banner) return null;
	const tiles = rest.slice(0, TILES);
	return (
		<section
			aria-label={dict.home.hero}
			className="mx-auto flex w-full max-w-[113rem] max-sm:flex-col phone:flex-col sm:h-[clamp(14rem,30vw,22.625rem)]"
		>
			<HeroBanner
				product={banner}
				lang={lang}
				platform={dict.platforms[banner.platform]}
				viewDeal={dict.home.viewDeal}
			/>
			{tiles.length > 0 && (
				<ul className="flex max-sm:h-44 max-sm:gap-2 max-sm:overflow-x-auto max-sm:page-x max-sm:py-2 phone:h-44 phone:gap-2 phone:overflow-x-auto phone:page-x phone:py-2 sm:w-[42%] md:w-[30%]">
					{tiles.map((p) => (
						<li
							key={p.slug}
							className="h-full shrink-0 max-sm:aspect-[3/4] phone:aspect-[3/4] sm:flex-1 sm:border-l sm:border-bg-1"
						>
							<Link
								href={productHref(lang, p.slug)}
								aria-label={p.name}
								className="block size-full hover:opacity-90"
							>
								<CoverImage
									imageKey={p.imageKey}
									name={p.name}
									decorative
									className="size-full"
								/>
							</Link>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}

function HeroBanner({
	product,
	lang,
	platform,
	viewDeal,
}: {
	product: ProductView;
	lang: string;
	platform: string;
	viewDeal: string;
}) {
	return (
		<Link
			href={productHref(lang, product.slug)}
			className="group relative flex min-w-0 flex-1 items-stretch overflow-hidden bg-card max-sm:h-56 phone:h-56"
		>
			<CoverImage
				imageKey={product.imageKey}
				name={product.name}
				decorative
				className="absolute inset-0 size-full scale-110 opacity-50 blur-2xl"
			/>
			<span
				aria-hidden="true"
				className="absolute inset-0 bg-gradient-to-r from-card via-card/80 to-transparent"
			/>
			<span className="relative flex min-w-0 flex-1 flex-col justify-center gap-2 p-5 md:p-10">
				<span className="text-xs font-bold text-muted-2 uppercase">
					{platform}
				</span>
				<span className="line-clamp-2 text-xl font-extrabold md:text-4xl">
					{product.name}
				</span>
				<span className="font-mono text-2xl font-bold tabular-nums">
					{product.final}
				</span>
				<span
					className={buttonClasses(
						"primary",
						"md",
						"mt-1 self-start group-hover:opacity-90",
					)}
				>
					{viewDeal}
				</span>
			</span>
			<CoverImage
				imageKey={product.imageKey}
				name={product.name}
				decorative
				className="relative h-full w-auto shrink-0 shadow-lg shadow-shadow"
			/>
		</Link>
	);
}
