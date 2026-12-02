"use client";

import {
	ChevronDown,
	Gamepad2,
	Headset,
	type LucideIcon,
	Settings,
	ShoppingCart,
	User,
	Wallet,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Dictionary } from "@/i18n/dictionaries";

type Labels = Dictionary["account"]["nav"];
type Key = keyof Labels;
type Entry = { label: Key; icon: LucideIcon } & (
	| { path: string }
	| { children: [Key, string, string?][] }
);

// Mirrors the reference store's account sidebar. No "Change password":
// login is magic-link only.
const ENTRIES: Entry[] = [
	{
		label: "myAccount",
		icon: User,
		children: [
			["overview", ""],
			["loginHistory", "/login-history"],
		],
	},
	{
		label: "balance",
		icon: Wallet,
		children: [
			["wallet", "/balance"],
			["transactions", "/balance/transactions"],
			["cashback", "/balance/cashback"],
			["bonus", "/balance/bonus"],
			["redeem", "/balance/redeem"],
			// Add funds = buy a Codevault gift card (TODO(catalog): seed one).
			["addFunds", "", "/all?text=Codevault%20Gift%20Card"],
		],
	},
	{ label: "orders", icon: ShoppingCart, path: "/orders" },
	{ label: "keys", icon: Gamepad2, path: "/keys" },
	{ label: "tickets", icon: Headset, path: "/tickets" },
	{
		label: "settings",
		icon: Settings,
		children: [
			["personal", "/settings"],
			["connectedApps", "/settings/connected-apps"],
			["mfa", "/settings/mfa"],
		],
	},
];

const row = "flex w-full items-center gap-3 px-4 py-3 text-sm font-bold";

export function AccountNav({ labels, lang }: { labels: Labels; lang: string }) {
	const pathname = usePathname();
	const base = `/${lang}/account`;
	const current = (path: string) => pathname === base + path;

	return (
		<nav
			aria-label={labels.label}
			className="bg-nav md:min-h-full md:w-60 md:shrink-0"
		>
			<ul>
				{ENTRIES.map((e) => {
					const Icon = e.icon;
					if ("path" in e) {
						const on = current(e.path);
						return (
							<li key={e.label}>
								<Link
									href={base + e.path}
									aria-current={on ? "page" : undefined}
									className={`${row} ${on ? "bg-surface-2" : "hover:bg-surface-2/50"}`}
								>
									<Icon aria-hidden size={20} />
									{labels[e.label]}
								</Link>
							</li>
						);
					}
					const open = e.children.some(([, p, out]) => !out && current(p));
					return (
						<li key={e.label}>
							{/* <details> keeps groups usable without JavaScript. */}
							<details open={open} className="group">
								<summary
									className={`${row} cursor-pointer list-none hover:bg-surface-2/50 [&::-webkit-details-marker]:hidden`}
								>
									<Icon aria-hidden size={20} />
									<span className="flex-1">{labels[e.label]}</span>
									<ChevronDown
										aria-hidden
										size={16}
										className="transition-transform group-open:rotate-180"
									/>
								</summary>
								<ul className="bg-bg-2 pb-2">
									{e.children.map(([key, path, outside]) => {
										const on = !outside && current(path);
										return (
											<li key={key}>
												<Link
													href={outside ? `/${lang}${outside}` : base + path}
													aria-current={on ? "page" : undefined}
													className={`block py-1.5 pr-4 pl-12 text-sm ${on ? "text-foreground" : "text-muted hover:text-foreground"}`}
												>
													{labels[key]}
												</Link>
											</li>
										);
									})}
								</ul>
							</details>
						</li>
					);
				})}
			</ul>
		</nav>
	);
}
