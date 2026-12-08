import "server-only";
import {
	DeleteObjectCommand,
	PutObjectCommand,
	S3Client,
} from "@aws-sdk/client-s3";
import { assetEnv } from "./asset-env";

// Keys are never reused (covers by slug, avatars by random name), so caches may keep them forever.
export const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";

let storage: { client: S3Client; bucket: string } | undefined;

// Built on first use: at build time the production env is not there yet.
function bucketClient() {
	if (!storage) {
		const env = assetEnv(process.env);
		storage = {
			bucket: env.bucket,
			client: new S3Client({
				endpoint: env.endpoint,
				// R2 ignores the region; the SDK still requires one.
				region: "auto",
				// MinIO serves buckets by path, not by subdomain.
				forcePathStyle: true,
				credentials: {
					accessKeyId: env.accessKeyId,
					secretAccessKey: env.secretAccessKey,
				},
			}),
		};
	}
	return storage;
}

export async function putObject(
	key: string,
	body: Buffer,
	contentType: string,
): Promise<void> {
	const { client, bucket } = bucketClient();
	await client.send(
		new PutObjectCommand({
			Bucket: bucket,
			Key: key,
			Body: body,
			ContentType: contentType,
			CacheControl: IMMUTABLE_CACHE_CONTROL,
		}),
	);
}

export async function deleteObject(key: string): Promise<void> {
	const { client, bucket } = bucketClient();
	await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}
