import { describe, expect, it } from "vitest";
import { featuredOffer } from "./featured";
import type { OfferView, ProductPageView } from "./types";

const offer = (vendorName: string, finalCents: number): OfferView => ({
	vendorName,
	rating: "9.0",
	verified: true,
	original: "",
	final: "",
	originalCents: finalCents,
	finalCents,
	inStock: 1,
	discountPercent: 0,
});
const page = (recommended: OfferView[], others: OfferView[]) =>
	({ recommended, others }) as unknown as ProductPageView;

describe("featuredOffer", () => {
	it("picks the first recommended offer", () => {
		expect(
			featuredOffer(page([offer("A", 900), offer("B", 100)], [offer("C", 50)]))
				?.vendorName,
		).toBe("A");
	});
	it("falls back to the cheapest other offer", () => {
		expect(
			featuredOffer(page([], [offer("C", 500), offer("D", 300)]))?.vendorName,
		).toBe("D");
	});
	it("returns null with no offers", () => {
		expect(featuredOffer(page([], []))).toBeNull();
	});
	it("skips sold-out offers when one is in stock", () => {
		const soldOut = { ...offer("A", 100), inStock: 0 };
		expect(
			featuredOffer(page([soldOut, offer("B", 900)], [offer("C", 50)]))
				?.vendorName,
		).toBe("B");
		expect(
			featuredOffer(
				page([soldOut], [offer("C", 500), { ...offer("D", 300), inStock: 0 }]),
			)?.vendorName,
		).toBe("C");
	});
	it("still features a sold-out offer when nothing is in stock", () => {
		const soldOut = { ...offer("A", 100), inStock: 0 };
		expect(featuredOffer(page([soldOut], []))?.vendorName).toBe("A");
	});
});
