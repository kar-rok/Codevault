// @vitest-environment node
import { create } from "@bufbuild/protobuf";
import { Code, ConnectError } from "@connectrpc/connect";
import { describe, expect, it, vi } from "vitest";
import {
	GetLandingResponseSchema,
	ListCategoryProductsResponseSchema,
	Platform,
	ProductSchema,
} from "@/gen/codevault/catalog/v1/catalog_service_pb";
import { type CatalogClient, createGrpcSource } from "./grpc-source";

const product = create(ProductSchema, {
	slugId: "abc123",
	name: "Elden Ring",
	platform: Platform.PSN,
	imageUrl: "",
	originalCents: 1018,
	finalCents: 865,
	discountPercent: 15,
	regionLabel: "Europe",
	compatible: false,
});

function fakeClient(overrides: Partial<CatalogClient>): CatalogClient {
	return {
		getLanding: vi.fn(),
		listCategoryProducts: vi.fn(),
		...overrides,
	} as CatalogClient;
}

describe("grpc catalog source", () => {
	it("maps a category response to view models", async () => {
		const listCategoryProducts = vi.fn().mockResolvedValue(
			create(ListCategoryProductsResponseSchema, {
				category: { slug: "games", title: "Games" },
				products: [product],
			}),
		);
		const source = createGrpcSource(fakeClient({ listCategoryProducts }));
		const view = await source.getCategory("games", "LT");
		expect(listCategoryProducts).toHaveBeenCalledWith({
			slug: "games",
			viewerCountry: "LT",
		});
		expect(view).toEqual({
			slug: "games",
			title: "Games",
			products: [
				{
					slugId: "abc123",
					name: "Elden Ring",
					platform: "psn",
					imageUrl: null,
					original: "€10.18",
					final: "€8.65",
					discountPercent: 15,
					regionLabel: "Europe",
					compatible: false,
				},
			],
		});
	});

	it("maps the landing response", async () => {
		const getLanding = vi.fn().mockResolvedValue(
			create(GetLandingResponseSchema, {
				rows: [{ key: "top-games", title: "Top games", products: [product] }],
				brands: [{ slug: "psn", title: "PSN", imageUrl: "/b/psn.png" }],
			}),
		);
		const view = await createGrpcSource(fakeClient({ getLanding })).getLanding(
			"LT",
		);
		expect(view.rows[0].key).toBe("top-games");
		expect(view.rows[0].products[0].final).toBe("€8.65");
		expect(view.brands).toEqual([
			{ slug: "psn", title: "PSN", imageUrl: "/b/psn.png" },
		]);
	});

	it("returns null for NOT_FOUND", async () => {
		const listCategoryProducts = vi
			.fn()
			.mockRejectedValue(new ConnectError("nope", Code.NotFound));
		const source = createGrpcSource(fakeClient({ listCategoryProducts }));
		await expect(source.getCategory("missing", "LT")).resolves.toBeNull();
	});

	it("rethrows other errors", async () => {
		const listCategoryProducts = vi
			.fn()
			.mockRejectedValue(new ConnectError("down", Code.Unavailable));
		const source = createGrpcSource(fakeClient({ listCategoryProducts }));
		await expect(source.getCategory("games", "LT")).rejects.toThrow("down");
	});
});
