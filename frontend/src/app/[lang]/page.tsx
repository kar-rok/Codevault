import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CategoryStrip } from "@/components/landing/CategoryStrip";
import { Hero } from "@/components/landing/Hero";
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
import { categoryHref } from "@/lib/routes";

// Collection key → dictionary title and "Show all" target. Unknown keys
// (new CMS rows) fall back to the DB title and /{lang}/{key}.
const rowMeta: Record<
	string,
	{ title: keyof Dictionary["home"]; slug: string }
> = {
	// Collections have no page of their own: Show all opens the category.
	recommended: { title: "recommended", slug: "games" },
	"top-games": { title: "topGames", slug: "games" },
	"best-selling-gift-cards": { title: "giftCards", slug: "egift-cards" },
	upcoming: { title: "upcoming", slug: "pre-orders" },
};

type Section = { key: string; title: string; slug: string } & (
	| { kind: "product"; products: ProductView[] }
	| { kind: "brand"; brands: BrandView[] }
);

export default async function Home({ params }: PageProps<"/[lang]">) {
	const { lang } = await params;
	// Live prices: render per request, so builds never need the backend.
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
			slug: meta?.slug ?? "games",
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
			<Hero products={heroProducts(catalog.rows)} lang={lang} dict={dict} />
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
					showAllHref={categoryHref(lang, slug)}
					dict={dict}
					lang={lang}
				/>
			))}
			<PaymentBar label={dict.home.payments} />
		</main>
	);
}

// The hero features the recommended row (else the first row).
function heroProducts(rows: { key: string; products: ProductView[] }[]) {
	return (rows.find((r) => r.key === "recommended") ?? rows[0])?.products ?? [];
}
