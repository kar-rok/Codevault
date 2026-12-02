// @vitest-environment node
import { create } from "@bufbuild/protobuf";
import { Code, ConnectError } from "@connectrpc/connect";
import { describe, expect, it, vi } from "vitest";
import {
	GetLandingResponseSchema,
	GetProductResponseSchema,
	ListCategoryProductsResponseSchema,
	ListProductsResponseSchema,
	Platform,
	ProductSchema,
	ProductType,
} from "@/gen/codevault/catalog/v1/catalog_service_pb";
import { type CatalogClient, createGrpcSource } from "./grpc-source";

const product = create(ProductSchema, {
	slug: "abc123",
	name: "Elden Ring",
	type: ProductType.DIGITAL_KEY,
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
		listProducts: vi.fn(),
		getProduct: vi.fn(),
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
					slug: "abc123",
					name: "Elden Ring",
					type: "digital_key",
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

	it("maps product stock from the product page and the search list only", async () => {
		const sold = create(ProductSchema, { ...product, inStock: true });
		const getProduct = vi
			.fn()
			.mockResolvedValue(
				create(GetProductResponseSchema, { product: { card: sold } }),
			);
		const listProducts = vi
			.fn()
			.mockResolvedValue(
				create(ListProductsResponseSchema, { products: [sold] }),
			);
		const source = createGrpcSource(fakeClient({ getProduct, listProducts }));
		expect((await source.getProduct("abc123", "LT"))?.product.inStock).toBe(
			true,
		);
		expect((await source.listProducts("LT"))[0].inStock).toBe(true);
		const getLanding = vi.fn().mockResolvedValue(
			create(GetLandingResponseSchema, {
				rows: [{ key: "k", title: "K", products: [sold] }],
			}),
		);
		const landing = await createGrpcSource(
			fakeClient({ getLanding }),
		).getLanding("LT");
		expect(landing.rows[0].products[0].inStock).toBeUndefined();
	});

	it("rethrows other errors", async () => {
		const listCategoryProducts = vi
			.fn()
			.mockRejectedValue(new ConnectError("down", Code.Unavailable));
		const source = createGrpcSource(fakeClient({ listCategoryProducts }));
		await expect(source.getCategory("games", "LT")).rejects.toThrow("down");
	});

	it("maps a product page", async () => {
		const getProduct = vi.fn().mockResolvedValue(
			create(GetProductResponseSchema, {
				product: {
					card: product,
					description: "Mock.",
					languages: ["English"],
					releaseDate: "2022-02-25",
					publisher: "",
					developers: ["Ironmoss"],
					supportedCountries: ["GB", "IE"],
					minSpecs: {
						os: "Windows 10",
						cpu: "i5",
						gpu: "GTX 960",
						ram: "8 GB",
						storage: "60 GB",
					},
				},
				recommended: [
					{
						vendorName: "PixelVault",
						vendorRating: 9.75,
						vendorVerified: true,
						originalCents: 1018,
						finalCents: 865,
						discountPercent: 15,
						inStock: 3,
					},
				],
				others: [
					{
						vendorName: "BytePort",
						vendorRating: 7,
						vendorVerified: false,
						originalCents: 1200,
						finalCents: 1200,
						discountPercent: 0,
					},
				],
			}),
		);
		const view = await createGrpcSource(fakeClient({ getProduct })).getProduct(
			"abc123",
			"LT",
		);
		expect(getProduct).toHaveBeenCalledWith({
			slug: "abc123",
			viewerCountry: "LT",
		});
		expect(view?.product).toMatchObject({
			slug: "abc123",
			description: "Mock.",
			languages: ["English"],
			releaseDate: "2022-02-25",
			publisher: null,
			developers: ["Ironmoss"],
			supportedCountries: ["GB", "IE"],
			minSpecs: {
				os: "Windows 10",
				cpu: "i5",
				gpu: "GTX 960",
				ram: "8 GB",
				storage: "60 GB",
			},
		});
		expect(view?.viewerCountry).toBe("LT");
		expect(view?.recommended).toEqual([
			{
				vendorName: "PixelVault",
				rating: "9.75",
				verified: true,
				original: "€10.18",
				final: "€8.65",
				discountPercent: 15,
				originalCents: 1018,
				finalCents: 865,
				inStock: 3,
			},
		]);
		expect(view?.others[0]).toMatchObject({
			vendorName: "BytePort",
			rating: "7.00",
			verified: false,
			final: "€12.00",
		});
	});

	it("maps missing details to null", async () => {
		const getProduct = vi
			.fn()
			.mockResolvedValue(
				create(GetProductResponseSchema, { product: { card: product } }),
			);
		const view = await createGrpcSource(fakeClient({ getProduct })).getProduct(
			"abc123",
			"LT",
		);
		expect(view?.product.releaseDate).toBeNull();
		expect(view?.product.minSpecs).toBeNull();
		expect(view?.recommended).toEqual([]);
	});

	it("returns null for an unknown product", async () => {
		const getProduct = vi
			.fn()
			.mockRejectedValue(new ConnectError("nope", Code.NotFound));
		await expect(
			createGrpcSource(fakeClient({ getProduct })).getProduct("missing", "LT"),
		).resolves.toBeNull();
	});

	it("lists every product for the viewer", async () => {
		const listProducts = vi
			.fn()
			.mockResolvedValue(
				create(ListProductsResponseSchema, { products: [product] }),
			);
		const source = createGrpcSource(fakeClient({ listProducts }));
		const all = await source.listProducts("LT");
		expect(listProducts).toHaveBeenCalledWith({ viewerCountry: "LT" });
		expect(all).toHaveLength(1);
		expect(all[0]).toMatchObject({
			slug: "abc123",
			platform: "psn",
			keywords: [],
		});
	});
});
