"use client";

import { type ReactNode, useState, useTransition } from "react";
import { addToCart } from "@/app/actions/cart";
import type { Dictionary } from "@/i18n/dictionaries";
import { AddedModal } from "./AddedModal";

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
	const [pending, start] = useTransition();
	const [added, setAdded] = useState<number | null>(null);
	// The root layout sets <html lang>; cards don't all know the locale.
	const [lang, setLang] = useState("en");

	const add = () =>
		start(async () => {
			const lang = document.documentElement.lang || "en";
			setLang(lang);
			const { count } = await addToCart(slug, vendor, mode, lang);
			if (mode === "modal") setAdded(count);
		});

	return (
		<>
			<button
				type="button"
				onClick={add}
				disabled={pending || disabled}
				aria-label={rest["aria-label"]}
				className={className}
			>
				{children}
			</button>
			{added !== null && labels && (
				<AddedModal
					count={added}
					lang={lang}
					labels={labels}
					onClose={() => setAdded(null)}
				/>
			)}
		</>
	);
}
