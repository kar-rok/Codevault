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
import { Avatar } from "@/components/ui/Avatar";
import type { Dictionary } from "@/i18n/dictionaries";
import { authClient } from "@/lib/auth/auth-client";
import { formatEur } from "@/lib/catalog/format";

type Props = {
	labels: Dictionary["accountMenu"];
	lang: string;
	name: string;
	image: string | null;
	/** Wallet balance; null when it couldn't be loaded (no amount shown). */
	balanceCents: number | null;
};

const item =
	"flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-surface";

export function AccountMenu({
	labels,
	lang,
	name,
	image,
	balanceCents,
}: Props) {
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
				<Avatar name={name} image={image} size="sm" />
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
						<Avatar name={name} image={image} />
						<span className="truncate text-sm font-bold">{name}</span>
					</div>
					{/* No wishlist page yet: listed, but disabled. */}
					<div
						role="menuitem"
						aria-disabled="true"
						tabIndex={-1}
						className={`${item} border-b border-white/15 opacity-50`}
					>
						<Heart aria-hidden size={18} />
						{labels.favorites}
					</div>
					<Link role="menuitem" href={base} className={item} onClick={close}>
						<User aria-hidden size={18} />
						{labels.account}
					</Link>
					<Link
						role="menuitem"
						href={`${base}/balance`}
						className={item}
						onClick={close}
					>
						<Wallet aria-hidden size={18} />
						<span className="flex-1">{labels.balance}</span>
						{balanceCents !== null && (
							<span className="font-bold text-success">
								{formatEur(balanceCents)}
							</span>
						)}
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
