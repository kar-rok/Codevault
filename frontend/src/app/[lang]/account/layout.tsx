import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AccountNav } from "@/components/account/AccountNav";
import { getDictionary, hasLocale } from "@/i18n/dictionaries";
import { getSession } from "@/lib/auth/session";
import { PATH_HEADER } from "@/proxy";

export default async function AccountLayout({
	children,
	params,
}: LayoutProps<"/[lang]/account">) {
	const { lang } = await params;
	if (!hasLocale(lang)) notFound();
	if (!(await getSession())) {
		const path = (await headers()).get(PATH_HEADER) ?? `/${lang}/account`;
		redirect(`/${lang}/login?next=${encodeURIComponent(path)}`);
	}
	const { account } = await getDictionary(lang);
	return (
		<main className="flex-1 bg-bg-1">
			<div className="flex w-full flex-col gap-6 page-x py-8 md:flex-row">
				<AccountNav labels={account.nav} lang={lang} />
				<section className="min-w-0 flex-1">{children}</section>
			</div>
		</main>
	);
}
