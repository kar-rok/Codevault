const DEV_ENDPOINT = "http://localhost:9100";
const DEV_BUCKET = "codevault-assets";
// The dev MinIO bucket is public-read, standing in for R2's custom domain.
export const DEV_ASSET_BASE_URL = `${DEV_ENDPOINT}/${DEV_BUCKET}`;
// MinIO's stock root credentials: only the local docker-compose MinIO accepts them.
const DEV_MINIO_KEY = "minioadmin";

const REQUIRED_IN_PRODUCTION = [
	"ASSET_BASE_URL",
	"R2_ENDPOINT",
	"R2_ACCESS_KEY_ID",
	"R2_SECRET_ACCESS_KEY",
	"R2_BUCKET",
] as const;

export type AssetEnv = {
	baseURL: string;
	endpoint: string;
	accessKeyId: string;
	secretAccessKey: string;
	bucket: string;
};

export function assetEnv(env: NodeJS.ProcessEnv): AssetEnv {
	if (env.NODE_ENV === "production") requireProductionEnv(env);
	return {
		baseURL: env.ASSET_BASE_URL || DEV_ASSET_BASE_URL,
		endpoint: env.R2_ENDPOINT || DEV_ENDPOINT,
		accessKeyId: env.R2_ACCESS_KEY_ID || DEV_MINIO_KEY,
		secretAccessKey: env.R2_SECRET_ACCESS_KEY || DEV_MINIO_KEY,
		bucket: env.R2_BUCKET || DEV_BUCKET,
	};
}

function requireProductionEnv(env: NodeJS.ProcessEnv) {
	for (const name of REQUIRED_IN_PRODUCTION) {
		if (!env[name]) throw new Error(`${name} must be set in production`);
	}
}
