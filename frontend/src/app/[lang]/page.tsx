import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CategoryStrip } from "@/components/landing/CategoryStrip";
import { GenreGrid } from "@/components/landing/GenreGrid";
import { HeroCarousel } from "@/components/landing/HeroCarousel";
import { PaymentBar } from "@/components/landing/PaymentBar";
import { ProductRow } from "@/components/landing/ProductRow";
import { SectionBand } from "@/components/landing/SectionBand";
import { type Dictionary, getDictionary, hasLocale } from "@/i18n/dictionaries";
import {
	type BrandView,
	getCatalog,
	type ProductView,
	viewerCountry,
} from "@/lib/catalog";

// Collection key → dictionary title and "Show all" target. Unknown keys
// (new CMS rows) fall back to the DB title and /{lang}/{key}.
const rowMeta: Record<
	string,
	{ title: keyof Dictionary["home"]; slug: string }
> = {
	recommended: { title: "recommended", slug: "recommended" },
	"top-games": { title: "topGames", slug: "top-games" },
	"best-selling-gift-cards": { title: "giftCards", slug: "gift-cards" },
	upcoming: { title: "upcoming", slug: "upcoming" },
};

type Section = { key: string; title: string; slug: string } & (
	| { kind: "product"; products: ProductView[] }
	| { kind: "brand"; brands: BrandView[] }
);

// Catalog data is per-request (live prices); render at request time so a
// missing category is a real 404 and builds never need the backend.
export const instant = false;

export default async function Home({ params }: PageProps<"/[lang]">) {
	const { lang } = await params;
	await connection();
	if (!hasLocale(lang)) notFound();
	const [dict, catalog] = await Promise.all([
		getDictionary(lang),
		getCatalog().getLanding(viewerCountry()),
	]);

	const rows: Section[] = catalog.rows.map((row) => {
		const meta = rowMeta[row.key];
		return {
			key: row.key,
			kind: "product",
			title: meta ? dict.home[meta.title] : row.title,
			slug: meta?.slug ?? row.key,
			products: row.products,
		};
	});
	// eGift brands sit after the second product row.
	const sections: Section[] = [
		...rows.slice(0, 2),
		{
			key: "egift",
			kind: "brand",
			title: dict.home.eGift,
			slug: "egift-cards",
			brands: catalog.brands,
		},
		...rows.slice(2),
	];

	return (
		<main className="flex-1">
			<HeroCarousel />
			<SectionBand tone={1}>
				<CategoryStrip
					items={dict.categories}
					lang={lang}
					labels={dict.carousel}
				/>
			</SectionBand>
			{sections.map(({ key, slug, ...section }, i) => (
				<ProductRow
					key={key}
					{...section}
					tone={i % 2 === 0 ? 1 : 2}
					showAllHref={`/${lang}/${slug}`}
					dict={dict}
					lang={lang}
				/>
			))}
			<SectionBand tone={2} title={dict.home.genres}>
				<GenreGrid
					genres={dict.genres}
					lang={lang}
					loadMore={dict.home.loadMore}
				/>
			</SectionBand>
			<PaymentBar label={dict.home.payments} />
		</main>
	);
}
