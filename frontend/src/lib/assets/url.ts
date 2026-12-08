import { DEV_ASSET_BASE_URL } from "./asset-env";

// next.config.ts inlines ASSET_BASE_URL at build time, so client components
// (mini-cart, search) build the same URLs as the server.
const configuredBaseURL = process.env.ASSET_BASE_URL || DEV_ASSET_BASE_URL;

export function assetURL(
	key: string | null,
	baseURL: string = configuredBaseURL,
): string | null {
	if (!key) return null;
	return `${baseURL.replace(/\/+$/, "")}/${key.replace(/^\/+/, "")}`;
}
