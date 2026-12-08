"use client";

import { Info, ShoppingCart, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { buttonClasses } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";
import type { PricedCart } from "@/lib/cart/price";
import { formatEur } from "@/lib/catalog/format";
import { useCartView } from "./CartState";
import { LineNotes } from "./LineNotes";
import { LineThumb } from "./LineThumb";

type MiniCartProps = {
	cart: PricedCart;
	lang: string;
	labels: Dictionary["cart"];
};

// Header cart dropdown. Prices come from the server; changes in flight show
// at once (CartState).
export function MiniCart({ cart: server, lang, labels }: MiniCartProps) {
	const cart = useCartView(server);
	const [open, setOpen] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const panelId = useId();
	const titleId = useId();

	useEffect(() => {
		if (!open) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			setOpen(false);
			button.current?.focus();
		};
		const onDown = (e: PointerEvent) => {
			if (!root.current?.contains(e.target as Node)) setOpen(false);
		};
		document.addEventListener("keydown", onKey);
		document.addEventListener("pointerdown", onDown);
		return () => {
			document.removeEventListener("keydown", onKey);
			document.removeEventListener("pointerdown", onDown);
		};
	}, [open]);

	const close = () => setOpen(false);

	return (
		<div ref={root} className="relative">
			<button
				ref={button}
				type="button"
				aria-label={labels.open}
				aria-expanded={open}
				aria-controls={open ? panelId : undefined}
				onClick={() => setOpen((v) => !v)}
				className="relative flex size-10 items-center justify-center text-muted-2 hover:text-foreground"
			>
				<ShoppingCart aria-hidden size={22} />
				{cart.count > 0 && (
					<span className="absolute top-0.5 right-0.5 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[0.625rem] font-bold text-primary-foreground">
						{cart.count}
					</span>
				)}
			</button>
			{open && (
				<div
					id={panelId}
					role="dialog"
					aria-labelledby={titleId}
					className="absolute top-full right-0 z-50 mt-2 flex w-[min(24rem,calc(100vw-2rem))] flex-col bg-nav text-foreground shadow-lg"
				>
					<div className="flex items-center justify-between border-b border-surface-2 p-4">
						<h2 id={titleId} className="font-bold">
							{labels.title}
						</h2>
						<button type="button" onClick={close} aria-label={labels.close}>
							<X aria-hidden="true" className="size-5" />
						</button>
					</div>
					{cart.lines.length === 0 ? (
						<div className="flex flex-col items-center gap-2 p-8 text-center">
							<Info aria-hidden="true" className="size-8 text-muted" />
							<p className="font-bold">{labels.emptyTitle}</p>
							<p className="text-sm text-muted">{labels.emptyText}</p>
						</div>
					) : (
						<>
							<ul className="flex max-h-80 flex-col overflow-y-auto">
								{cart.lines.map((line) => (
									<li
										key={`${line.slug}|${line.vendor}`}
										className="flex gap-3 border-b border-surface-2 p-4"
									>
										<LineThumb imageKey={line.imageKey} />
										<div className="flex min-w-0 flex-1 flex-col gap-0.5">
											<p className="truncate text-sm font-bold">{line.name}</p>
											<p className="text-xs text-muted">
												{labels.soldBy.replace("{vendor}", line.vendor)}
											</p>
											<p className="text-xs text-muted">
												{labels.qty.replace("{qty}", String(line.qty))}
											</p>
											<LineNotes line={line} labels={labels} />
										</div>
										{line.available && (
											<p className="font-mono text-sm font-bold tabular-nums">
												{formatEur(line.lineCents)}
											</p>
										)}
									</li>
								))}
							</ul>
							<div className="flex flex-col gap-3 p-4">
								<p className="flex justify-between font-bold">
									<span>{labels.total}</span>
									<span className="font-mono tabular-nums">
										{formatEur(cart.subtotalCents)}
									</span>
								</p>
								<Link
									href={`/${lang}/checkout`}
									onClick={close}
									className={buttonClasses()}
								>
									{labels.viewCart}
								</Link>
							</div>
						</>
					)}
				</div>
			)}
		</div>
	);
}
