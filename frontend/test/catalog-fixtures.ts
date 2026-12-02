import type {
	CategoryView,
	LandingView,
	OfferView,
	ProductPageView,
	ProductView,
} from "@/lib/catalog";

export function product(overrides: Partial<ProductView> = {}): ProductView {
	return {
		slug: "abc123",
		name: "Elden Ring",
		type: "digital_key",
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
		product({ slug: `${key}-${i}`, name: `${title} ${i}` }),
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
			product({ slug: "x2", name: "Hades", compatible: false }),
		],
	},
	{ slug: "empty", title: "Empty", products: [] },
];

export function offer(overrides: Partial<OfferView> = {}): OfferView {
	return {
		vendorName: "PixelVault",
		rating: "9.80",
		verified: true,
		original: "€10.18",
		final: "€8.65",
		originalCents: 1018,
		finalCents: 865,
		discountPercent: 15,
		inStock: 5,
		...overrides,
	};
}

export function productPage(
	overrides: Partial<ProductPageView> = {},
): ProductPageView {
	return {
		product: {
			...product({ slug: "elden-ring-pc-steam-key-global" }),
			description: "A mock description.",
			languages: ["English", "German"],
			releaseDate: "2022-02-25",
			publisher: "Northwind Interactive",
			developers: ["Ironmoss", "Redbrook"],
			supportedCountries: [],
			minSpecs: {
				os: "Windows 10 64-bit",
				cpu: "Intel Core i5-4460",
				gpu: "NVIDIA GTX 960",
				ram: "8 GB",
				storage: "60 GB",
			},
		},
		viewerCountry: "LT",
		recommended: [
			offer(),
			offer({ vendorName: "NovaCodes", rating: "9.40", final: "€9.10" }),
		],
		others: [
			offer({ vendorName: "KeyHarbor", verified: false, final: "€11.00" }),
		],
		...overrides,
	};
}
