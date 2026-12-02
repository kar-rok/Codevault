"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Dictionary } from "@/i18n/dictionaries";

type Labels = Dictionary["account"]["nav"];

const ITEMS: [keyof Labels, string][] = [
	["overview", ""],
	["orders", "/orders"],
	["keys", "/keys"],
	["loginHistory", "/login-history"],
	["settings", "/settings"],
	["connectedApps", "/settings/connected-apps"],
];

export function AccountNav({ labels, lang }: { labels: Labels; lang: string }) {
	const pathname = usePathname();
	return (
		<nav aria-label={labels.label} className="md:w-56 md:shrink-0">
			<ul className="flex gap-1 overflow-x-auto md:flex-col">
				{ITEMS.map(([key, path]) => {
					const href = `/${lang}/account${path}`;
					const current = pathname === href;
					return (
						<li key={key}>
							<Link
								href={href}
								aria-current={current ? "page" : undefined}
								className={`block whitespace-nowrap rounded-control px-3 py-2 text-sm ${
									current
										? "bg-surface font-bold"
										: "text-muted hover:text-foreground"
								} ${key === "connectedApps" ? "md:pl-6" : ""}`}
							>
								{labels[key]}
							</Link>
						</li>
					);
				})}
			</ul>
		</nav>
	);
}
