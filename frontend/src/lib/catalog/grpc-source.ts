import "server-only";
import { Code, ConnectError } from "@connectrpc/connect";
import {
	Platform as PlatformPb,
	type Product,
} from "@/gen/codevault/catalog/v1/catalog_service_pb";
import { catalogClient } from "@/lib/grpc/client";
import { formatEur } from "./format";
import type { CatalogSource, Platform, ProductView } from "./types";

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

function toView(p: Product): ProductView {
	return {
		slugId: p.slugId,
		name: p.name,
		platform: platforms[p.platform] ?? "other",
		imageUrl: p.imageUrl || null,
		original: formatEur(p.originalCents),
		final: formatEur(p.finalCents),
		discountPercent: p.discountPercent,
		regionLabel: p.regionLabel,
		compatible: p.compatible,
	};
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
					imageUrl: b.imageUrl,
				})),
			};
		},
		async getCategory(slug, country) {
			try {
				const res = await c().listCategoryProducts({
					slug,
					viewerCountry: country,
				});
				return {
					slug: res.category?.slug ?? slug,
					title: res.category?.title ?? "",
					products: res.products.map(toView),
				};
			} catch (err) {
				if (ConnectError.from(err).code === Code.NotFound) return null;
				throw err;
			}
		},
	};
}
