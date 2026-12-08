import type { NextConfig } from "next";
import { DEV_ASSET_BASE_URL } from "./src/lib/assets/asset-env";

const assetBaseURL = (process.env.ASSET_BASE_URL || DEV_ASSET_BASE_URL).replace(
	/\/+$/,
	"",
);

const nextConfig: NextConfig = {
	// Inlined so client components (mini-cart, search) build asset URLs too.
	env: { ASSET_BASE_URL: assetBaseURL },
	experimental: {
		// Above the action's 4 MB avatar limit plus multipart overhead, so
		// users hit that check (with its message) rather than this one.
		serverActions: { bodySizeLimit: "5mb" },
	},
	images: {
		remotePatterns: [new URL(`${assetBaseURL}/**`)],
	},
	turbopack: {
		rules: {
			"*.css": {
				loaders: ["@tailwindcss/turbopack"],
				as: "*.css",
			},
		},
	},
};

export default nextConfig;
