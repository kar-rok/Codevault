import "server-only";
import { createGrpcSource } from "./grpc-source";
import type { CatalogSource } from "./types";

export * from "./types";

let source: CatalogSource | undefined;

// Picks the catalog implementation. gRPC today.
export function getCatalog(): CatalogSource {
	source ??= createGrpcSource();
	return source;
}

// Viewer country until geolocation exists. ISO 3166 alpha-2, any case.
export function viewerCountry(): string {
	const country = (process.env.VIEWER_COUNTRY ?? "LT").trim().toUpperCase();
	if (!/^[A-Z]{2}$/.test(country)) {
		throw new Error(
			`VIEWER_COUNTRY must be a two-letter country code, got "${process.env.VIEWER_COUNTRY}"`,
		);
	}
	return country;
}
