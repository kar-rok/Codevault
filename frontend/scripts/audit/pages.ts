// Pages the audit measures. Slugs come from backend/db/seed/seed.sql.
export const PRODUCT_SLUG = "elden-ring-pc-steam-key-global";
export const PRODUCT_VENDOR = "PixelVault";
export const CATEGORY_SLUG = "games";

export type AuditPage = {
	name: string;
	path: string;
	signedIn: boolean;
	/** Public pages are held to the SEO target too. */
	public: boolean;
	/** False for the payment page: Stripe.js is not ours. */
	perf: boolean;
	/** Needs a line in the cart. */
	cart: boolean;
};

export const LIGHTHOUSE_PAGES: AuditPage[] = [
	{
		name: "home",
		path: "/en",
		signedIn: false,
		public: true,
		perf: true,
		cart: false,
	},
	{
		name: "all",
		path: "/en/all",
		signedIn: false,
		public: true,
		perf: true,
		cart: false,
	},
	{
		name: "category",
		path: `/en/store/${CATEGORY_SLUG}`,
		signedIn: false,
		public: true,
		perf: true,
		cart: false,
	},
	{
		name: "product",
		path: `/en/${PRODUCT_SLUG}`,
		signedIn: false,
		public: true,
		perf: true,
		cart: false,
	},
	{
		name: "login",
		path: "/en/login",
		signedIn: false,
		public: true,
		perf: true,
		cart: false,
	},
	{
		name: "checkout",
		path: "/en/checkout",
		signedIn: false,
		public: false,
		perf: true,
		cart: true,
	},
	{
		name: "account",
		path: "/en/account",
		signedIn: true,
		public: false,
		perf: true,
		cart: false,
	},
	{
		name: "orders",
		path: "/en/account/orders",
		signedIn: true,
		public: false,
		perf: true,
		cart: false,
	},
	{
		name: "payment",
		path: "/en/checkout/payment",
		signedIn: false,
		public: false,
		perf: false,
		cart: true,
	},
];

// An orders search nothing matches: the empty-state line.
export const ORDER_SEARCH_MISS = "/en/account/orders?q=no-such-order-zzz";

// The guest cart cookie (lib/cart/line.ts CART_COOKIE) with one line.
export const CART_COOKIE = `cv_cart=${encodeURIComponent(
	JSON.stringify([{ slug: PRODUCT_SLUG, vendor: PRODUCT_VENDOR, qty: 1 }]),
)}`;

const STATIC_ROOTS = new Set([
	"all",
	"login",
	"register",
	"checkout",
	"account",
	"store",
	"keys",
]);

// One representative per route, so the mobile pass is not 100 product pages.
export function routeTemplate(path: string): string {
	const [pathname] = path.split("?");
	const parts = pathname.split("/").filter(Boolean);
	const [lang, root, ...rest] = parts;
	if (!root) return `/${lang}`;
	if (!STATIC_ROOTS.has(root)) return `/${lang}/[product]`;
	if (root === "store" && rest.length) return `/${lang}/store/[category]`;
	if (root === "keys" && rest.length) return `/${lang}/keys/[token]`;
	if (root === "account" && rest[0] === "tickets" && rest[1])
		return `/${lang}/account/tickets/[id]`;
	if (root === "account" && rest[0] === "orders" && rest[1])
		return `/${lang}/account/orders/[orderId]`;
	if (root === "checkout" && rest[0] === "complete")
		return `/${lang}/checkout/complete/[orderId]`;
	return pathname;
}
