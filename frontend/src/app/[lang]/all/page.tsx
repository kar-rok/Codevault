import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ProductCard } from "@/components/landing/ProductCard";
import { getDictionary, hasLocale } from "@/i18n/dictionaries";
import { getCatalog, viewerCountry } from "@/lib/catalog";
import { productHref } from "@/lib/routes";
import { MAX_QUERY, MIN_QUERY, searchProducts } from "@/lib/search/search";

export default async function SearchPage({
	params,
	searchParams,
}: PageProps<"/[lang]/all">) {
	const { lang } = await params;
	if (!hasLocale(lang)) notFound();
	const raw = (await searchParams).text;
	const query = (Array.isArray(raw) ? raw[0] : (raw ?? ""))
		.trim()
		.slice(0, MAX_QUERY);
	const dict = await getDictionary(lang);

	if (query.length < MIN_QUERY) {
		return (
			<main className="flex-1 bg-bg-1">
				<p className="w-full page-x py-16 text-center text-muted">
					{dict.searchPage.tooShort}
				</p>
			</main>
		);
	}

	// Live prices: render per request, so builds never need the backend.
	await connection();
	const results = searchProducts(
		await getCatalog().listProducts(viewerCountry()),
		query,
		dict.platforms,
	);

	return (
		<main className="flex-1 bg-bg-1">
			<div className="w-full page-x py-8">
				<h1 className="mb-6 text-2xl font-extrabold md:text-[2rem]">
					{dict.searchPage.title.replace("{query}", query)}
				</h1>
				{results.length === 0 ? (
					<p className="py-16 text-center text-muted">
						{dict.searchPage.empty.replace("{query}", query)}
					</p>
				) : (
					<ul className="grid grid-cols-2 gap-5 md:grid-cols-3 lg:grid-cols-4 desk:grid-cols-5">
						{results.map((product) => (
							<li key={product.slug}>
								<ProductCard
									product={product}
									labels={dict.card}
									platformLabel={dict.platforms[product.platform]}
									href={productHref(lang, product.slug)}
									headingLevel={2}
								/>
							</li>
						))}
					</ul>
				)}
			</div>
		</main>
	);
}
