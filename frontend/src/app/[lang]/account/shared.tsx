import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getDictionary, hasLocale } from "@/i18n/dictionaries";
import { getSession } from "@/lib/auth/session";
import { PATH_HEADER } from "@/proxy";

// Guard in layout AND every page: layouts aren't re-rendered on client
// navigation, so a page must not trust that the layout just checked.
export async function accountContext(params: Promise<{ lang: string }>) {
	const { lang } = await params;
	if (!hasLocale(lang)) notFound();
	const user = await getSession();
	if (!user) {
		const path = (await headers()).get(PATH_HEADER) ?? `/${lang}/account`;
		redirect(`/${lang}/login?next=${encodeURIComponent(path)}`);
	}
	const dict = await getDictionary(lang);
	return { lang, dict, t: dict.account, user };
}

// Breadcrumb ("Section • Page") + uppercase page title.
export function PageHeader({
	section,
	title,
	hideTitle,
}: {
	section: string;
	title: string;
	hideTitle?: boolean;
}) {
	return (
		<header className="mb-6">
			<p className="mb-3 text-xs text-muted">
				{section} <span aria-hidden>•</span> {title}
			</p>
			<h1
				className={
					hideTitle
						? "sr-only"
						: "text-lg font-extrabold uppercase tracking-wide"
				}
			>
				{title}
			</h1>
		</header>
	);
}

export function Card({
	title,
	action,
	children,
	className = "",
}: {
	title?: string;
	action?: ReactNode;
	children: ReactNode;
	className?: string;
}) {
	return (
		<section className={`rounded-control bg-card p-5 shadow ${className}`}>
			{(title || action) && (
				<div className="mb-4 flex items-center justify-between gap-4">
					{title && (
						<h2 className="text-xs font-extrabold uppercase tracking-wide">
							{title}
						</h2>
					)}
					{action}
				</div>
			)}
			{children}
		</section>
	);
}

export const th = "px-4 py-3 text-left text-xs font-bold uppercase text-muted";
export const td = "px-4 py-3 text-sm";
