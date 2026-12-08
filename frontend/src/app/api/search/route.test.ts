// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProductView } from "@/lib/catalog/types";

const listProducts = vi.fn();
// A plain function, not a vi.fn: vitest reports a mock's rejection as a test error.
let failing = false;
vi.mock("@/lib/catalog", () => ({
	getCatalog: () => ({
		listProducts: (country: string) =>
			failing ? Promise.reject(new Error("down")) : listProducts(country),
	}),
	viewerCountry: () => "LT",
}));

const { GET } = await import("./route");

function product(name: string): ProductView {
	return {
		slug: name.toLowerCase().replaceAll(" ", "-"),
		name,
		type: "digital_key",
		platform: "steam",
		imageKey: null,
		original: "€10.00",
		final: "€10.00",
		discountPercent: 0,
		regionLabel: "Global",
		compatible: true,
	};
}

const get = (query: string) =>
	GET(new Request(`http://localhost/api/search?${query}`) as never);

describe("GET /api/search", () => {
	beforeEach(() => {
		listProducts.mockReset();
		failing = false;
	});

	it("returns empty results for short text without loading products", async () => {
		const res = await get("text=el&lang=en");
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ results: [] });
		expect(listProducts).not.toHaveBeenCalled();
	});

	it("rejects text over 100 characters", async () => {
		const res = await get(`text=${"a".repeat(101)}&lang=en`);
		expect(res.status).toBe(400);
	});

	it("rejects an unknown language", async () => {
		const res = await get("text=elden&lang=xx");
		expect(res.status).toBe(400);
	});

	it("returns 502 when the backend fails", async () => {
		failing = true;
		const res = await get("text=elden&lang=en");
		expect(res.status).toBe(502);
		expect(await res.json()).toHaveProperty("error");
	});

	it("returns at most 6 matches priced for the viewer", async () => {
		listProducts.mockResolvedValue(
			Array.from({ length: 10 }, (_, i) => product(`Elden Ring ${i}`)),
		);
		const res = await get("text=elden&lang=en");
		expect(res.status).toBe(200);
		const { results } = await res.json();
		expect(results).toHaveLength(6);
		expect(listProducts).toHaveBeenCalledWith("LT");
	});

	it("matches keywords without sending them", async () => {
		listProducts.mockResolvedValue([
			{ ...product("GTA V Premium"), keywords: ["grand theft auto"] },
			product("Elden Ring"),
		]);
		const { results } = await (await get("text=grand%20theft&lang=en")).json();
		expect(results.map((p: ProductView) => p.name)).toEqual(["GTA V Premium"]);
		expect(results[0]).not.toHaveProperty("keywords");
	});
});
