import "server-only";
import { viewerCountry } from "@/lib/catalog";
import { getCart } from "./index";
import { type PricedCart, priceCart } from "./price";

// The visitor's cart, priced now for their country.
export async function currentCart(): Promise<PricedCart> {
	return priceCart(await getCart(), viewerCountry());
}
