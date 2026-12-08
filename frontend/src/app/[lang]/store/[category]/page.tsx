import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ProductCard } from "@/components/landing/ProductCard";
import { getDictionary, hasLocale } from "@/i18n/dictionaries";
import { isCategorySlug } from "@/i18n/reserved-slugs";
import { getCatalog, viewerCountry } from "@/lib/catalog";
import { productHref } from "@/lib/routes";

export default async function CategoryPage({
	params,
}: PageProps<"/[lang]/store/[category]">) {
	const { lang, category: slug } = await params;
	if (!hasLocale(lang) || !isCategorySlug(slug)) notFound();
	// Live prices: render per request, so builds never need the backend.
	await connection();
	const [dict, category] = await Promise.all([
		getDictionary(lang),
		getCatalog().getCategory(slug, viewerCountry()),
	]);
	if (!category) notFound();

	return (
		<main className="flex-1 bg-bg-1">
			<div className="w-full page-x py-8">
				<h1 className="mb-6 text-2xl font-extrabold md:text-[2rem]">
					{category.title}
				</h1>
				{category.products.length === 0 ? (
					<p className="py-16 text-center text-muted">{dict.category.empty}</p>
				) : (
					<ul className="grid grid-cols-2 gap-5 md:grid-cols-3 lg:grid-cols-4 desk:grid-cols-5">
						{category.products.map((product) => (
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
