"use client";

import {
	ChevronDown,
	Gamepad2,
	Heart,
	LogOut,
	ShoppingCart,
	User,
	Wallet,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import { authClient } from "@/lib/auth/auth-client";

type Props = {
	labels: Dictionary["accountMenu"];
	lang: string;
	name: string;
};

const item =
	"flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-surface";

export function AccountMenu({ labels, lang, name }: Props) {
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
	const router = useRouter();
	const signOut = async () => {
		close();
		await authClient.signOut();
		router.push(`/${lang}`);
		router.refresh();
	};
	const base = `/${lang}/account`;

	return (
		<div ref={root} className="relative">
			<button
				ref={button}
				type="button"
				aria-label={`${labels.open}: ${name}`}
				aria-haspopup="menu"
				aria-expanded={open}
				aria-controls={open ? menuId : undefined}
				onClick={() => setOpen((v) => !v)}
				className="flex h-10 items-center gap-1.5 text-sm font-bold whitespace-nowrap hover:text-primary"
			>
				<User aria-hidden size={20} />
				<span className="max-w-32 truncate max-md:sr-only">{name}</span>
				<ChevronDown aria-hidden size={16} className="max-md:hidden" />
			</button>
			{open && (
				<div
					id={menuId}
					role="menu"
					className="absolute right-0 z-50 mt-1 w-64 overflow-hidden rounded-control bg-surface-2 py-1 shadow-lg"
				>
					<div className="flex items-center gap-3 border-b border-white/15 px-4 py-3">
						<span className="flex size-8 items-center justify-center rounded-full bg-surface">
							<User aria-hidden size={16} />
						</span>
						<span className="truncate text-sm font-bold">{name}</span>
					</div>
					<Link
						role="menuitem"
						href={`/${lang}/wishlist`}
						className={`${item} border-b border-white/15`}
						onClick={close}
					>
						<Heart aria-hidden size={18} />
						{labels.favorites}
					</Link>
					<Link role="menuitem" href={base} className={item} onClick={close}>
						<User aria-hidden size={18} />
						{labels.account}
					</Link>
					{/* TODO(balance): real wallet total. */}
					<Link
						role="menuitem"
						href={`${base}/balance`}
						className={item}
						onClick={close}
					>
						<Wallet aria-hidden size={18} />
						<span className="flex-1">{labels.balance}</span>
						<span className="font-bold text-success">€0.00</span>
					</Link>
					<Link
						role="menuitem"
						href={`${base}/orders`}
						className={item}
						onClick={close}
					>
						<ShoppingCart aria-hidden size={18} />
						{labels.orders}
					</Link>
					<Link
						role="menuitem"
						href={`${base}/keys`}
						className={item}
						onClick={close}
					>
						<Gamepad2 aria-hidden size={18} />
						{labels.keys}
					</Link>
					<button
						role="menuitem"
						type="button"
						onClick={signOut}
						className={`${item} font-bold`}
					>
						<LogOut aria-hidden size={18} />
						{labels.logout}
					</button>
				</div>
			)}
		</div>
	);
}
