import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CheckoutHeader } from "@/components/checkout/CheckoutHeader";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { SiteShell } from "@/components/layout/SiteShell";
import { getDictionary, hasLocale, locales } from "@/i18n/dictionaries";
import { getSession } from "@/lib/auth/session";
import { currentCart } from "@/lib/cart/current";
import { walletBalanceCents } from "@/lib/checkout/wallet-balance";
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
	const [dict, user, cart] = await Promise.all([
		getDictionary(lang),
		getSession(),
		currentCart(),
	]);
	const balanceCents = user ? await walletBalanceCents() : null;
	// /checkout gets its own distraction-free shell (no nav, search or footer).
	const checkout = (step: 1 | 2 | 3) => (
		<CheckoutHeader dict={dict} lang={lang} step={step} />
	);
	return (
		<html lang={lang} className={`${metropolis.variable} antialiased`}>
			<body className="flex min-h-dvh flex-col overflow-x-hidden">
				<SiteShell
					lang={lang}
					site={
						<SiteHeader
							dict={dict}
							lang={lang}
							user={user}
							balanceCents={balanceCents}
							cart={cart}
						/>
					}
					footer={<SiteFooter dict={dict} lang={lang} />}
					checkout={{ 1: checkout(1), 2: checkout(2), 3: checkout(3) }}
				>
					{children}
				</SiteShell>
			</body>
		</html>
	);
}
