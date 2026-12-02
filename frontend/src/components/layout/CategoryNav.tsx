"use client";

import { Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { categoryHref } from "@/lib/routes";

type CategoryNavProps = {
	nav: { label: string; slug: string }[];
	lang: string;
};

export function CategoryNav({ nav, lang }: CategoryNavProps) {
	// The account area has its own sidebar; no store categories there.
	if (usePathname().startsWith(`/${lang}/account`)) return null;
	return (
		<nav className="block bg-nav compact:hidden auto-sm:hidden">
			<ul className="scrollbar-none flex gap-6 overflow-x-auto page-x py-3.5 text-base whitespace-nowrap text-muted-2">
				{nav.map((item, i) => (
					<li key={item.slug}>
						<Link
							href={categoryHref(lang, item.slug)}
							className="flex items-center gap-2 hover:text-foreground"
						>
							{i === 0 && <Menu aria-hidden size={16} />}
							{item.label}
						</Link>
					</li>
				))}
			</ul>
		</nav>
	);
}
