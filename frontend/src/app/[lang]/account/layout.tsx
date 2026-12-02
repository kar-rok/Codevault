import { AccountNav } from "@/components/account/AccountNav";
import { accountContext } from "./shared";

export default async function AccountLayout({
	children,
	params,
}: LayoutProps<"/[lang]/account">) {
	const { lang, t } = await accountContext(params);
	return (
		<main className="flex flex-1 flex-col bg-bg-2 md:flex-row">
			<AccountNav labels={t.nav} lang={lang} />
			<section className="min-w-0 flex-1 px-4 py-6 md:px-8">{children}</section>
		</main>
	);
}
