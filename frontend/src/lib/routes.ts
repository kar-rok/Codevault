// Storefront URLs. Categories live under /store so product slugs can own the
// locale root, like Codevault.
export function categoryHref(lang: string, slug: string): string {
	return `/${lang}/store/${slug}`;
}

export function productHref(lang: string, slug: string): string {
	return `/${lang}/${slug}`;
}
