"use client";

import { CircleCheck, ShoppingCart, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { buttonClasses } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";

type AddedModalProps = {
	count: number;
	lang: string;
	labels: Dictionary["card"]["added"];
	onClose: () => void;
};

// "Added to cart" confirmation, like the reference store's.
export function AddedModal({ count, lang, labels, onClose }: AddedModalProps) {
	const ref = useRef<HTMLDialogElement>(null);
	const titleId = useId();
	const [before, after] = labels.count.split("{count}");

	useEffect(() => {
		ref.current?.showModal();
	}, []);

	const close = () => ref.current?.close();

	// Portaled to <body>: card actions fade out off hover and would hide it.
	return createPortal(
		// biome-ignore lint/a11y/useKeyWithClickEvents: backdrop click is a pointer shortcut; Esc and the buttons close it too.
		<dialog
			ref={ref}
			aria-labelledby={titleId}
			onClose={onClose}
			onClick={(e) => e.target === e.currentTarget && close()}
			className="m-auto w-[min(26rem,calc(100vw-2rem))] bg-nav p-6 text-foreground backdrop:bg-backdrop"
		>
			<button
				type="button"
				onClick={close}
				aria-label={labels.close}
				className="absolute top-4 right-4"
			>
				<X aria-hidden="true" className="size-5" />
			</button>
			<div className="flex flex-col items-center gap-3 text-center">
				<span className="relative">
					<ShoppingCart aria-hidden="true" className="size-12 text-primary" />
					<CircleCheck
						aria-hidden="true"
						className="absolute -right-2 -bottom-1 size-6 rounded-full bg-nav text-success"
					/>
				</span>
				<h2 id={titleId} className="text-xl font-bold">
					{labels.title}
				</h2>
				<p className="text-sm text-muted">
					{before}
					<strong className="text-foreground">
						{count} {after.trim().split(" ")[0]}
					</strong>{" "}
					{after.trim().split(" ").slice(1).join(" ")}
				</p>
				<div className="mt-2 grid w-full grid-cols-2 gap-3">
					<button type="button" onClick={close} className={buttonClasses()}>
						{labels.continue}
					</button>
					<Link href={`/${lang}/checkout`} className={buttonClasses("outline")}>
						{labels.viewCart}
					</Link>
				</div>
			</div>
		</dialog>,
		document.body,
	);
}
