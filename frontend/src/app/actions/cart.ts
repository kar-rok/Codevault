"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { hasLocale } from "@/i18n/dictionaries";
import { addLine, type CartLine, removeLine, setQty } from "@/lib/cart";
import { type PricedCart, priceCart } from "@/lib/cart/price";
import {
	type CatalogSource,
	getCatalog,
	type ProductPageView,
	viewerCountry,
} from "@/lib/catalog";
import { featuredOffer } from "@/lib/catalog/featured";

// The browser shows the change at once (CartState) and takes the cart
// returned here. Only cart pages, whose content depends on the cart
// (discounts, picks), re-render: the header has the returned cart.
export type CartResult =
	| { ok: true; count: number; cart: PricedCart }
	| { ok: false; error: "unavailable" | "failed"; count?: undefined };

const failed = (where: string, err: unknown): CartResult => {
	console.error(
		`[cart] ${where} failed:`,
		err instanceof Error ? err.message : "unknown error",
	);
	return { ok: false, error: "failed" };
};

// Each product is loaded once per action: finding the offer and pricing the
// new cart share it.
function onceEach(catalog: CatalogSource): CatalogSource {
	const pages = new Map<string, Promise<ProductPageView | null>>();
	return {
		...catalog,
		getProduct(slug, country) {
			const key = `${slug}|${country}`;
			const page = pages.get(key) ?? catalog.getProduct(slug, country);
			pages.set(key, page);
			return page;
		},
	};
}

async function priced(
	lines: CartLine[],
	catalog: CatalogSource,
	refreshPage: boolean,
): Promise<CartResult> {
	const cart = await priceCart(lines, viewerCountry(), catalog);
	if (refreshPage) refresh();
	return { ok: true, count: cart.count, cart };
}

// Adds one unit of a vendor's offer; null vendor = the product's featured offer.
// Unknown products or vendors add nothing.
export async function addToCart(
	slug: string,
	vendor: string | null,
	mode: "modal" | "buy",
	lang: string,
	refreshPage = false,
): Promise<CartResult> {
	const catalog = onceEach(getCatalog());
	let result: CartResult;
	try {
		const page =
			typeof slug === "string" && slug.length <= 200
				? await catalog.getProduct(slug, viewerCountry())
				: null;
		const offers = page ? [...page.recommended, ...page.others] : [];
		const offer =
			vendor === null && page
				? featuredOffer(page)
				: offers.find((o) => o.vendorName === vendor);
		if (!offer) return { ok: false, error: "unavailable" };
		result = await priced(
			await addLine(slug, offer.vendorName),
			catalog,
			Boolean(refreshPage),
		);
	} catch (err) {
		return failed("add", err);
	}
	if (mode === "buy") redirect(`/${hasLocale(lang) ? lang : "en"}/checkout`);
	return result;
}

// Quantity and removal live on the cart pages only.
export async function updateQty(
	slug: string,
	vendor: string,
	qty: number,
): Promise<CartResult> {
	try {
		const lines = await setQty(String(slug), String(vendor), Number(qty));
		return await priced(lines, getCatalog(), true);
	} catch (err) {
		return failed("quantity", err);
	}
}

export async function removeFromCart(
	slug: string,
	vendor: string,
): Promise<CartResult> {
	try {
		const lines = await removeLine(String(slug), String(vendor));
		return await priced(lines, getCatalog(), true);
	} catch (err) {
		return failed("remove", err);
	}
}
