"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { hasLocale } from "@/i18n/dictionaries";
import { addLine, getCart, removeLine, setQty } from "@/lib/cart";
import { getCatalog, viewerCountry } from "@/lib/catalog";
import { featuredOffer } from "@/lib/catalog/featured";

const count = async () => (await getCart()).reduce((n, l) => n + l.qty, 0);

// Adds one unit of a seller's offer; null seller = the product's featured offer.
// Unknown products or sellers add nothing.
export async function addToCart(
	slug: string,
	seller: string | null,
	mode: "modal" | "buy",
	lang: string,
): Promise<{ count: number }> {
	const page =
		typeof slug === "string" && slug.length <= 200
			? await getCatalog().getProduct(slug, viewerCountry())
			: null;
	const offers = page ? [...page.recommended, ...page.others] : [];
	const offer =
		seller === null && page
			? featuredOffer(page)
			: offers.find((o) => o.sellerName === seller);
	if (offer) {
		await addLine(slug, offer.sellerName);
		revalidatePath("/", "layout");
	}
	if (mode === "buy" && offer) {
		redirect(`/${hasLocale(lang) ? lang : "en"}/checkout`);
	}
	return { count: await count() };
}

export async function updateQty(slug: string, seller: string, qty: number) {
	await setQty(String(slug), String(seller), Number(qty));
	revalidatePath("/", "layout");
}

export async function removeFromCart(slug: string, seller: string) {
	await removeLine(String(slug), String(seller));
	revalidatePath("/", "layout");
}
