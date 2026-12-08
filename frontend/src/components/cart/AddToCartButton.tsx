"use client";

import { type ReactNode, startTransition, useState } from "react";
import { addToCart } from "@/app/actions/cart";
import type { Dictionary } from "@/i18n/dictionaries";
import { AddedModal } from "./AddedModal";
import { useCartState } from "./CartState";

type AddToCartButtonProps = {
	slug: string;
	/** Null adds the product's featured offer. */
	vendor: string | null;
	/** "buy" goes straight to checkout; "modal" confirms in place. */
	mode: "modal" | "buy";
	/** Needed for "modal". */
	labels?: Dictionary["card"]["added"];
	className?: string;
	disabled?: boolean;
	"aria-label"?: string;
	children: ReactNode;
};

// The cart count updates and the confirmation opens on the click; a refused
// add closes it again and rolls the count back (CartState).
export function AddToCartButton({
	slug,
	vendor,
	mode,
	labels,
	className,
	disabled = false,
	children,
	...rest
}: AddToCartButtonProps) {
	const cartState = useCartState();
	const [added, setAdded] = useState(false);
	const [aloneCount, setAloneCount] = useState(0);
	// The root layout sets <html lang>; cards don't all know the locale.
	const [lang, setLang] = useState("en");

	const add = () => {
		const lang = document.documentElement.lang || "en";
		setLang(lang);
		if (mode === "modal") setAdded(true);
		// Cart pages render discounts and picks from the cart on the server.
		const refreshPage = location.pathname.startsWith(`/${lang}/checkout`);
		const done = cartState
			? cartState.add(slug, vendor, { mode, lang, refreshPage })
			: addAlone(slug, vendor, mode, lang, refreshPage, setAloneCount);
		done.then((ok) => {
			if (!ok) setAdded(false);
		});
	};

	return (
		<>
			<button
				type="button"
				onClick={add}
				disabled={disabled}
				aria-label={rest["aria-label"]}
				className={className}
			>
				{children}
			</button>
			{added && labels && (
				<AddedModal
					count={cartState ? cartState.cart.count : aloneCount}
					lang={lang}
					labels={labels}
					onClose={() => setAdded(false)}
				/>
			)}
		</>
	);
}

// Outside a CartStateProvider (isolated renders): just run the action.
function addAlone(
	slug: string,
	vendor: string | null,
	mode: "modal" | "buy",
	lang: string,
	refreshPage: boolean,
	setCount: (count: number) => void,
) {
	return new Promise<boolean>((resolve) => {
		startTransition(async () => {
			const result = await addToCart(slug, vendor, mode, lang, refreshPage);
			if (result?.ok) startTransition(() => setCount(result.count));
			resolve(result ? result.ok : true);
		});
	});
}
