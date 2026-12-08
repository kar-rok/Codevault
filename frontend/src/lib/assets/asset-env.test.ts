import { describe, expect, it } from "vitest";
import { assetEnv } from "./asset-env";

const full = {
	NODE_ENV: "production",
	ASSET_BASE_URL: "https://assets.codevault.example",
	R2_ENDPOINT: "https://account.r2.cloudflarestorage.com",
	R2_ACCESS_KEY_ID: "id",
	R2_SECRET_ACCESS_KEY: "secret",
	R2_BUCKET: "codevault-assets",
} as NodeJS.ProcessEnv;

describe("assetEnv", () => {
	it("production without ASSET_BASE_URL throws naming it", () => {
		expect(() => assetEnv({ ...full, ASSET_BASE_URL: "" })).toThrow(
			"ASSET_BASE_URL must be set in production",
		);
	});

	it.each(Object.keys(full).filter((k) => k !== "NODE_ENV"))(
		"production without %s throws naming it",
		(name) => {
			expect(() => assetEnv({ ...full, [name]: "" })).toThrow(name);
		},
	);

	it("production with everything set passes", () => {
		expect(assetEnv(full)).toEqual({
			baseURL: "https://assets.codevault.example",
			endpoint: "https://account.r2.cloudflarestorage.com",
			accessKeyId: "id",
			secretAccessKey: "secret",
			bucket: "codevault-assets",
		});
	});

	it("dev falls back to the local MinIO", () => {
		expect(assetEnv({ NODE_ENV: "development" } as NodeJS.ProcessEnv)).toEqual({
			baseURL: "http://localhost:9100/codevault-assets",
			endpoint: "http://localhost:9100",
			accessKeyId: "minioadmin",
			secretAccessKey: "minioadmin",
			bucket: "codevault-assets",
		});
	});
});
