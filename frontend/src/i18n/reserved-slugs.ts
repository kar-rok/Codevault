// First path segments that can never be a category or product: app routes
// (current or planned) and locale codes. Checked before asking the catalog.
export const reservedSlugs: ReadonlySet<string> = new Set([
	"account",
	"all",
	"admin",
	"api",
	"auth",
	"cart",
	"categories",
	"checkout",
	"en",
	"help",
	"keys",
	"login",
	"logout",
	"orders",
	"product",
	"products",
	"register",
	"search",
	"settings",
	"store",
	"support",
	"wishlist",
]);

// Mirrors the backend's protovalidate slug rule.
const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function isCategorySlug(slug: string): boolean {
	return (
		slug.length <= 64 && slugPattern.test(slug) && !reservedSlugs.has(slug)
	);
}

export function isProductSlug(slug: string): boolean {
	return (
		slug.length <= 128 && slugPattern.test(slug) && !reservedSlugs.has(slug)
	);
}
