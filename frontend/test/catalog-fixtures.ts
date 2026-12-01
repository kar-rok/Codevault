import type { CategoryView, LandingView, ProductView } from "@/lib/catalog";

export function product(overrides: Partial<ProductView> = {}): ProductView {
	return {
		slugId: "abc123",
		name: "Elden Ring",
		platform: "steam",
		imageUrl: null,
		original: "€10.18",
		final: "€8.65",
		discountPercent: 15,
		regionLabel: "GLOBAL",
		compatible: true,
		...overrides,
	};
}

const row = (key: string, title: string, n = 3) => ({
	key,
	title,
	products: Array.from({ length: n }, (_, i) =>
		product({ slugId: `${key}-${i}`, name: `${title} ${i}` }),
	),
});

export const landing: LandingView = {
	rows: [
		row("recommended", "Recommended DB"),
		row("top-games", "Top DB"),
		row("best-selling-gift-cards", "Gift DB"),
		row("upcoming", "Upcoming DB"),
		row("new-collection", "Fresh from the CMS"),
	],
	brands: [
		{ slug: "psn", title: "PSN", imageUrl: "/b/psn.png" },
		{ slug: "xbox", title: "Xbox", imageUrl: "/b/xbox.png" },
	],
};

export const categories: CategoryView[] = [
	{
		slug: "games",
		title: "Games",
		products: [
			product(),
			product({ slugId: "x2", name: "Hades", compatible: false }),
		],
	},
	{ slug: "empty", title: "Empty", products: [] },
];
