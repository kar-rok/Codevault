import { describe, expect, it } from "vitest";
import { featuredOffer } from "./featured";
import type { OfferView, ProductPageView } from "./types";

const offer = (sellerName: string, finalCents: number): OfferView => ({
	sellerName,
	rating: "9.0",
	verified: true,
	original: "",
	final: "",
	originalCents: finalCents,
	finalCents,
	discountPercent: 0,
});
const page = (recommended: OfferView[], others: OfferView[]) =>
	({ recommended, others }) as unknown as ProductPageView;

describe("featuredOffer", () => {
	it("picks the first recommended offer", () => {
		expect(
			featuredOffer(page([offer("A", 900), offer("B", 100)], [offer("C", 50)]))
				?.sellerName,
		).toBe("A");
	});
	it("falls back to the cheapest other offer", () => {
		expect(
			featuredOffer(page([], [offer("C", 500), offer("D", 300)]))?.sellerName,
		).toBe("D");
	});
	it("returns null with no offers", () => {
		expect(featuredOffer(page([], []))).toBeNull();
	});
});
