import type { CatalogSource, CategoryView, LandingView } from "./types";

// In-memory catalog for tests and offline work.
export function createMemorySource(data: {
	landing: LandingView;
	categories: CategoryView[];
}): CatalogSource {
	return {
		getLanding: async () => data.landing,
		getCategory: async (slug) =>
			data.categories.find((c) => c.slug === slug) ?? null,
	};
}
