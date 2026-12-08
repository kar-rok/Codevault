export type Platform =
	| "steam"
	| "psn"
	| "xbox"
	| "nintendo"
	| "ea"
	| "ubisoft"
	| "other";

export type ProductType = "digital_key" | "direct_top_up";

export type ProductView = {
	slug: string;
	name: string;
	type: ProductType;
	platform: Platform;
	imageKey: string | null;
	/** Formatted, e.g. "€10.18". */
	original: string;
	final: string;
	/** 0 when there's no sale. */
	discountPercent: number;
	regionLabel: string;
	compatible: boolean;
	/** Only set where the backend fills it (product page, search list). */
	inStock?: boolean;
	/** Extra search terms; only set on products listed for search. */
	keywords?: string[];
};

export type BrandView = {
	slug: string;
	title: string;
	/** Object-storage key; null shows the title as text. */
	imageKey: string | null;
};

export type LandingView = {
	rows: { key: string; title: string; products: ProductView[] }[];
	brands: BrandView[];
};

export type CategoryView = {
	slug: string;
	title: string;
	products: ProductView[];
};

export type MinSpecsView = {
	os: string;
	cpu: string;
	gpu: string;
	ram: string;
	storage: string;
};

export type ProductDetailView = ProductView & {
	description: string;
	languages: string[];
	/** ISO date, null when unknown. */
	releaseDate: string | null;
	publisher: string | null;
	developers: string[];
	minSpecs: MinSpecsView | null;
	/** ISO 3166-1 alpha-2 codes; empty means global. */
	supportedCountries: string[];
};

export type OfferView = {
	vendorName: string;
	/** One decimal, e.g. "9.8". */
	rating: string;
	verified: boolean;
	original: string;
	final: string;
	originalCents: number;
	finalCents: number;
	discountPercent: number;
	/** Free keys; 0 means sold out. */
	inStock: number;
};

export type ProductPageView = {
	product: ProductDetailView;
	/** ISO 3166-1 alpha-2 code the page was priced for. */
	viewerCountry: string;
	/** Up to 3, ranked by the backend. */
	recommended: OfferView[];
	/** Cheapest first. */
	others: OfferView[];
};

// Pages depend on this, never on the transport, so the backend can be
// swapped without touching callers.
export interface CatalogSource {
	getLanding(country: string): Promise<LandingView>;
	/** null when the category doesn't exist. */
	getCategory(slug: string, country: string): Promise<CategoryView | null>;
	/** null when the product doesn't exist. */
	getProduct(slug: string, country: string): Promise<ProductPageView | null>;
	/** Every product that has offers, ordered by name. */
	listProducts(country: string): Promise<ProductView[]>;
}
