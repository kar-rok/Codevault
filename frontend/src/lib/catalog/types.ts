export type Platform =
	| "steam"
	| "psn"
	| "xbox"
	| "nintendo"
	| "ea"
	| "ubisoft"
	| "other";

export type ProductView = {
	slugId: string;
	name: string;
	platform: Platform;
	imageUrl: string | null;
	/** Formatted, e.g. "€10.18". */
	original: string;
	final: string;
	/** 0 when there's no sale. */
	discountPercent: number;
	regionLabel: string;
	compatible: boolean;
};

export type BrandView = { slug: string; title: string; imageUrl: string };

export type LandingView = {
	rows: { key: string; title: string; products: ProductView[] }[];
	brands: BrandView[];
};

export type CategoryView = {
	slug: string;
	title: string;
	products: ProductView[];
};

// Pages depend on this, never on the transport, so the backend can be
// swapped without touching callers.
export interface CatalogSource {
	getLanding(country: string): Promise<LandingView>;
	/** null when the category doesn't exist. */
	getCategory(slug: string, country: string): Promise<CategoryView | null>;
}
