import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ProductCard } from "@/components/landing/ProductCard";
import { getDictionary, hasLocale } from "@/i18n/dictionaries";
import { isCategorySlug } from "@/i18n/reserved-slugs";
import { getCatalog, viewerCountry } from "@/lib/catalog";

// Catalog data is per-request (live prices), so this renders at request time
// and builds never need the backend. The [lang] layout shell is prerendered,
// so a notFound() here streams the not-found UI with noindex (status 200).
export const instant = false;

export default async function CategoryPage({
	params,
}: PageProps<"/[lang]/[category]">) {
	const { lang, category: slug } = await params;
	if (!hasLocale(lang) || !isCategorySlug(slug)) notFound();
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
							<li key={product.slugId}>
								<ProductCard
									product={product}
									labels={dict.card}
									platformLabel={dict.platforms[product.platform]}
								/>
							</li>
						))}
					</ul>
				)}
			</div>
		</main>
	);
}
