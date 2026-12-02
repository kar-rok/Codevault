import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { getDictionary, hasLocale, locales } from "@/i18n/dictionaries";
import { getSession } from "@/lib/auth/session";
import { metropolis } from "@/theme/fonts";
import "../globals.css";

export function generateStaticParams() {
	return locales.map((lang) => ({ lang }));
}

export async function generateMetadata({
	params,
}: LayoutProps<"/[lang]">): Promise<Metadata> {
	const { lang } = await params;
	if (!hasLocale(lang)) return {};
	const dict = await getDictionary(lang);
	return { title: dict.meta.title, description: dict.meta.description };
}

export default async function RootLayout({
	children,
	params,
}: LayoutProps<"/[lang]">) {
	const { lang } = await params;
	if (!hasLocale(lang)) notFound();
	const [dict, user] = await Promise.all([getDictionary(lang), getSession()]);
	return (
		<html lang={lang} className={`${metropolis.variable} antialiased`}>
			<body className="flex min-h-dvh flex-col overflow-x-hidden">
				<SiteHeader dict={dict} lang={lang} user={user} />
				{children}
				<SiteFooter dict={dict} lang={lang} />
			</body>
		</html>
	);
}
