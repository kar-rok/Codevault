import "server-only";
import { Code, ConnectError } from "@connectrpc/connect";
import {
	type Offer,
	Platform as PlatformPb,
	type Product,
	ProductType as ProductTypePb,
} from "@/gen/codevault/catalog/v1/catalog_service_pb";
import { catalogClient } from "@/lib/grpc/client";
import { formatEur } from "./format";
import type {
	CatalogSource,
	OfferView,
	Platform,
	ProductType,
	ProductView,
} from "./types";

export type CatalogClient = ReturnType<typeof catalogClient>;

const platforms: Record<PlatformPb, Platform> = {
	[PlatformPb.UNSPECIFIED]: "other",
	[PlatformPb.STEAM]: "steam",
	[PlatformPb.PSN]: "psn",
	[PlatformPb.XBOX]: "xbox",
	[PlatformPb.NINTENDO]: "nintendo",
	[PlatformPb.EA]: "ea",
	[PlatformPb.UBISOFT]: "ubisoft",
	[PlatformPb.OTHER]: "other",
};

const productTypes: Record<ProductTypePb, ProductType> = {
	[ProductTypePb.UNSPECIFIED]: "digital_key",
	[ProductTypePb.DIGITAL_KEY]: "digital_key",
	[ProductTypePb.DIRECT_TOP_UP]: "direct_top_up",
};

function toView(p: Product): ProductView {
	return {
		slug: p.slug,
		name: p.name,
		type: productTypes[p.type] ?? "digital_key",
		platform: platforms[p.platform] ?? "other",
		imageKey: p.imageKey || null,
		original: formatEur(p.originalCents),
		final: formatEur(p.finalCents),
		discountPercent: p.discountPercent,
		regionLabel: p.regionLabel,
		compatible: p.compatible,
	};
}

function toOffer(o: Offer): OfferView {
	return {
		vendorName: o.vendorName,
		rating: o.vendorRating.toFixed(2),
		verified: o.vendorVerified,
		original: formatEur(o.originalCents),
		final: formatEur(o.finalCents),
		originalCents: o.originalCents,
		finalCents: o.finalCents,
		discountPercent: o.discountPercent,
		inStock: o.inStock,
	};
}

// Turns NOT_FOUND into null; rethrows anything else.
async function orNull<T>(load: () => Promise<T>): Promise<T | null> {
	try {
		return await load();
	} catch (err) {
		if (ConnectError.from(err).code === Code.NotFound) return null;
		throw err;
	}
}

// The only module that talks to the Go backend.
export function createGrpcSource(client?: CatalogClient): CatalogSource {
	const c = () => client ?? catalogClient();
	return {
		async getLanding(country) {
			const res = await c().getLanding({ viewerCountry: country });
			return {
				rows: res.rows.map((r) => ({
					key: r.key,
					title: r.title,
					products: r.products.map(toView),
				})),
				brands: res.brands.map((b) => ({
					slug: b.slug,
					title: b.title,
					imageKey: b.imageKey || null,
				})),
			};
		},
		async listProducts(country) {
			const res = await c().listProducts({ viewerCountry: country });
			return res.products.map((p) => ({
				...toView(p),
				inStock: p.inStock,
				keywords: p.keywords,
			}));
		},
		getCategory(slug, country) {
			return orNull(async () => {
				const res = await c().listCategoryProducts({
					slug,
					viewerCountry: country,
				});
				return {
					slug: res.category?.slug ?? slug,
					title: res.category?.title ?? "",
					products: res.products.map(toView),
				};
			});
		},
		getProduct(slug, country) {
			return orNull(async () => {
				const res = await c().getProduct({ slug, viewerCountry: country });
				const d = res.product;
				const card = d?.card;
				if (!d || !card) throw new Error(`product ${slug}: empty response`);
				return {
					product: {
						...toView(card),
						inStock: card.inStock,
						description: d.description,
						languages: d.languages,
						releaseDate: d.releaseDate || null,
						publisher: d.publisher || null,
						developers: d.developers,
						supportedCountries: d.supportedCountries,
						minSpecs: d.minSpecs
							? {
									os: d.minSpecs.os,
									cpu: d.minSpecs.cpu,
									gpu: d.minSpecs.gpu,
									ram: d.minSpecs.ram,
									storage: d.minSpecs.storage,
								}
							: null,
					},
					viewerCountry: country,
					recommended: res.recommended.map(toOffer),
					others: res.others.map(toOffer),
				};
			});
		},
	};
}
