// Storefront URLs. Categories live under /store so product slugs can own the
// locale root, like the reference store.
export function categoryHref(lang: string, slug: string): string {
	return `/${lang}/store/${slug}`;
}

export function productHref(lang: string, slug: string): string {
	return `/${lang}/${slug}`;
}

export function searchHref(lang: string, text: string): string {
	return `/${lang}/all?text=${encodeURIComponent(text)}`;
}
