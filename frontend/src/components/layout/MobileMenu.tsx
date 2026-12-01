"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { buttonClasses } from "@/components/ui/Button";
import { categoryHref } from "@/lib/routes";

type MobileMenuProps = {
	labels: {
		menu: string;
		close: string;
		login: string;
		register: string;
	};
	nav: { label: string; slug: string }[];
	lang: string;
};

export function MobileMenu({ labels, nav, lang }: MobileMenuProps) {
	const [open, setOpen] = useState(false);
	const trigger = useRef<HTMLButtonElement>(null);
	const dialog = useRef<HTMLDivElement>(null);
	const wasOpen = useRef(false);

	useEffect(() => {
		if (!open) {
			// Return focus to the trigger only after the drawer was open.
			if (wasOpen.current) trigger.current?.focus();
			wasOpen.current = false;
			return;
		}
		wasOpen.current = true;
		dialog.current?.querySelector<HTMLElement>("button")?.focus();
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") setOpen(false);
			if (e.key !== "Tab" || !dialog.current) return;
			// Keep Tab inside the modal drawer.
			const items = dialog.current.querySelectorAll<HTMLElement>("a, button");
			const first = items[0];
			const last = items[items.length - 1];
			if (e.shiftKey && document.activeElement === first) {
				e.preventDefault();
				last.focus();
			} else if (!e.shiftKey && document.activeElement === last) {
				e.preventDefault();
				first.focus();
			}
		};
		document.addEventListener("keydown", onKey);
		document.body.style.overflow = "hidden";
		return () => {
			document.removeEventListener("keydown", onKey);
			document.body.style.overflow = "";
		};
	}, [open]);

	const close = () => setOpen(false);

	return (
		<>
			<button
				ref={trigger}
				type="button"
				aria-label={labels.menu}
				aria-expanded={open}
				onClick={() => setOpen(true)}
				className="flex size-10 items-center justify-center"
			>
				<Menu aria-hidden size={24} />
			</button>
			{open && (
				<div className="fixed inset-0 z-50">
					<button
						type="button"
						tabIndex={-1}
						aria-hidden="true"
						onClick={close}
						className="absolute inset-0 bg-backdrop"
					/>
					<div
						ref={dialog}
						role="dialog"
						aria-modal="true"
						aria-label={labels.menu}
						className="absolute inset-y-0 right-0 flex w-72 max-w-[85vw] flex-col gap-4 overflow-y-auto bg-surface p-4"
					>
						<button
							type="button"
							aria-label={labels.close}
							onClick={close}
							className="flex size-10 items-center justify-center self-end"
						>
							<X aria-hidden size={24} />
						</button>
						<nav className="flex flex-col">
							{nav.map((item) => (
								<Link
									key={item.slug}
									href={categoryHref(lang, item.slug)}
									onClick={close}
									className="border-b border-surface-2 py-3 text-muted-2"
								>
									{item.label}
								</Link>
							))}
						</nav>
						<Link
							href={`/${lang}/login`}
							onClick={close}
							className={buttonClasses("outline")}
						>
							{labels.login}
						</Link>
						<Link
							href={`/${lang}/register`}
							onClick={close}
							className={buttonClasses("primary")}
						>
							{labels.register}
						</Link>
					</div>
				</div>
			)}
		</>
	);
}
