import type { OfferView, ProductPageView } from "./types";

const cheapest = (offers: OfferView[]) =>
	offers.reduce((a, b) => (b.finalCents < a.finalCents ? b : a));

// The offer a product's buy buttons use: top recommended, else cheapest other,
// preferring offers in stock. A fully sold-out product still features one.
export function featuredOffer(page: ProductPageView): OfferView | null {
	const pick = (offers: OfferView[], others: OfferView[]) =>
		offers[0] ?? (others.length > 0 ? cheapest(others) : null);
	const inStock = (o: OfferView) => o.inStock > 0;
	return (
		pick(page.recommended.filter(inStock), page.others.filter(inStock)) ??
		pick(page.recommended, page.others)
	);
}
