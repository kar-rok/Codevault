// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.fn();
const clientConfig = vi.fn();

vi.mock("@aws-sdk/client-s3", () => ({
	S3Client: class {
		constructor(config: unknown) {
			clientConfig(config);
		}
		send = send;
	},
	PutObjectCommand: class {
		constructor(readonly input: unknown) {}
	},
	DeleteObjectCommand: class {
		constructor(readonly input: unknown) {}
	},
}));

const { deleteObject, putObject } = await import("./storage");

describe("storage", () => {
	beforeEach(() => send.mockReset().mockResolvedValue({}));

	it("builds one path-style client for every call", async () => {
		await putObject("k", Buffer.from(""), "image/webp");
		await deleteObject("k");
		expect(clientConfig).toHaveBeenCalledOnce();
		expect(clientConfig.mock.calls[0][0]).toMatchObject({
			endpoint: "http://localhost:9100",
			forcePathStyle: true,
		});
	});

	it("putObject sends the immutable cache header and the content type", async () => {
		const body = Buffer.from("webp");
		await putObject("avatars/u/a.webp", body, "image/webp");
		expect(send).toHaveBeenCalledOnce();
		expect(send.mock.calls[0][0].input).toEqual({
			Bucket: "codevault-assets",
			Key: "avatars/u/a.webp",
			Body: body,
			ContentType: "image/webp",
			CacheControl: "public, max-age=31536000, immutable",
		});
	});

	it("deleteObject removes the key from the bucket", async () => {
		await deleteObject("avatars/u/a.webp");
		expect(send.mock.calls[0][0].input).toEqual({
			Bucket: "codevault-assets",
			Key: "avatars/u/a.webp",
		});
	});
});
