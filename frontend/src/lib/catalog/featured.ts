import type { OfferView, ProductPageView } from "./types";

// The offer a product's buy buttons use: top recommended, else cheapest other.
export function featuredOffer(page: ProductPageView): OfferView | null {
	if (page.recommended.length > 0) return page.recommended[0];
	if (page.others.length === 0) return null;
	return page.others.reduce((a, b) => (b.finalCents < a.finalCents ? b : a));
}
