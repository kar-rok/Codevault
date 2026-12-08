import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { CartStateProvider } from "@/components/cart/CartState";
import { CheckoutHeader } from "@/components/checkout/CheckoutHeader";
import { MockBanner } from "@/components/layout/MockBanner";
import { PhoneDetect } from "@/components/layout/PhoneDetect";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { SiteShell } from "@/components/layout/SiteShell";
import { getDictionary, hasLocale, locales } from "@/i18n/dictionaries";
import { getSession } from "@/lib/auth/session";
import { currentCart } from "@/lib/cart/current";
import { walletBalanceCents } from "@/lib/checkout/wallet-balance";
import { isPhoneRequest } from "@/lib/device";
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
	const [dict, user, cart, balanceCents, requestHeaders] = await Promise.all([
		getDictionary(lang),
		getSession(),
		currentCart(),
		getSession().then((user) => (user ? walletBalanceCents() : null)),
		headers(),
	]);
	const phone = isPhoneRequest(requestHeaders);
	// /checkout gets its own distraction-free shell (no nav, search or footer).
	const checkout = (step: 1 | 2 | 3) => (
		<CheckoutHeader dict={dict} lang={lang} step={step} />
	);
	return (
		<html
			lang={lang}
			className={`${metropolis.variable} antialiased`}
			data-device={phone ? "phone" : undefined}
		>
			<body className="flex min-h-dvh flex-col overflow-x-hidden">
				<PhoneDetect />
				<MockBanner text={dict.mock.banner} />
				<CartStateProvider initial={cart} errorText={dict.cart.error}>
					<SiteShell
						lang={lang}
						site={
							<SiteHeader
								dict={dict}
								lang={lang}
								user={user}
								balanceCents={balanceCents}
								cart={cart}
								phone={phone}
							/>
						}
						footer={<SiteFooter dict={dict} lang={lang} />}
						checkout={{ 1: checkout(1), 2: checkout(2), 3: checkout(3) }}
					>
						{children}
					</SiteShell>
				</CartStateProvider>
			</body>
		</html>
	);
}
