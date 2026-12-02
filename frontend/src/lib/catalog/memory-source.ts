import type {
	CatalogSource,
	CategoryView,
	LandingView,
	ProductPageView,
	ProductView,
} from "./types";

// In-memory catalog for tests and offline work.
export function createMemorySource(data: {
	landing: LandingView;
	categories: CategoryView[];
	products?: ProductPageView[];
	all?: ProductView[];
}): CatalogSource {
	return {
		getLanding: async () => data.landing,
		getCategory: async (slug) =>
			data.categories.find((c) => c.slug === slug) ?? null,
		getProduct: async (slug) =>
			data.products?.find((p) => p.product.slug === slug) ?? null,
		listProducts: async () => data.all ?? [],
	};
}
