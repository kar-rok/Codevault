"use client";

import { ChevronDown, User } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries";

type Props = {
	labels: Dictionary["accountMenu"];
	lang: string;
	username: string;
};

const item = "block w-full px-4 py-2 text-left text-sm hover:bg-surface-2";

export function AccountMenu({ labels, lang, username }: Props) {
	const [open, setOpen] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const menuId = useId();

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
	const base = `/${lang}/account`;

	return (
		<div ref={root} className="relative">
			<button
				ref={button}
				type="button"
				aria-label={`${labels.open}: ${username}`}
				aria-haspopup="menu"
				aria-expanded={open}
				aria-controls={open ? menuId : undefined}
				onClick={() => setOpen((v) => !v)}
				className="flex h-10 items-center gap-1.5 text-sm font-bold whitespace-nowrap hover:text-primary"
			>
				<User aria-hidden size={20} />
				<span className="max-w-32 truncate max-md:sr-only">{username}</span>
				<ChevronDown aria-hidden size={16} className="max-md:hidden" />
			</button>
			{open && (
				<div
					id={menuId}
					role="menu"
					className="absolute right-0 z-50 mt-1 w-48 overflow-hidden rounded-control bg-surface py-1 shadow-lg"
				>
					<Link role="menuitem" href={base} className={item} onClick={close}>
						{labels.account}
					</Link>
					<Link
						role="menuitem"
						href={`${base}/orders`}
						className={item}
						onClick={close}
					>
						{labels.orders}
					</Link>
					<Link
						role="menuitem"
						href={`${base}/keys`}
						className={item}
						onClick={close}
					>
						{labels.keys}
					</Link>
					<form action="/api/auth/logout" method="post">
						<input type="hidden" name="lang" value={lang} />
						<button role="menuitem" type="submit" className={item}>
							{labels.logout}
						</button>
					</form>
				</div>
			)}
		</div>
	);
}
