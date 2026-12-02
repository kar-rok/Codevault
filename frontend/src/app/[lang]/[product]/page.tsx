import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ProductContent } from "@/components/product/ProductContent";
import { getDictionary, hasLocale } from "@/i18n/dictionaries";
import { isProductSlug } from "@/i18n/reserved-slugs";
import { getCatalog, viewerCountry } from "@/lib/catalog";

export default async function ProductPage({
	params,
}: PageProps<"/[lang]/[product]">) {
	const { lang, product: slug } = await params;
	if (!hasLocale(lang) || !isProductSlug(slug)) notFound();
	// Live prices: render per request, so builds never need the backend.
	await connection();
	const [dict, page] = await Promise.all([
		getDictionary(lang),
		getCatalog().getProduct(slug, viewerCountry()),
	]);
	if (!page) notFound();

	return (
		<main className="flex-1 bg-bg-1">
			<div className="w-full page-x py-8">
				<ProductContent page={page} dict={dict} lang={lang} />
			</div>
		</main>
	);
}
