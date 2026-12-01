import { notFound } from "next/navigation";
import { CategoryStrip } from "@/components/landing/CategoryStrip";
import { GenreGrid } from "@/components/landing/GenreGrid";
import { HeroCarousel } from "@/components/landing/HeroCarousel";
import { PaymentBar } from "@/components/landing/PaymentBar";
import { ProductRow } from "@/components/landing/ProductRow";
import { SectionBand } from "@/components/landing/SectionBand";
import { getDictionary, hasLocale } from "@/i18n/dictionaries";
import { mockProducts } from "@/lib/mock/landing";

const rows = [
	{ key: "recommended", slug: "recommended", kind: "product" },
	{ key: "topGames", slug: "top-games", kind: "product" },
	{ key: "eGift", slug: "egift-cards", kind: "brand" },
	{ key: "giftCards", slug: "gift-cards", kind: "product" },
	{ key: "upcoming", slug: "upcoming", kind: "product" },
] as const;

export default async function Home({ params }: PageProps<"/[lang]">) {
	const { lang } = await params;
	if (!hasLocale(lang)) notFound();
	const dict = await getDictionary(lang);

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
			{rows.map((row, i) => (
				<ProductRow
					key={row.key}
					title={dict.home[row.key]}
					tone={i % 2 === 0 ? 1 : 2}
					kind={row.kind}
					showAllHref={`/${lang}/${row.slug}`}
					products={mockProducts(10, i)}
					dict={dict}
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
