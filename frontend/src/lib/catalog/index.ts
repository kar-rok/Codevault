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

// Viewer country until geolocation exists.
export function viewerCountry(): string {
	return process.env.VIEWER_COUNTRY ?? "LT";
}
