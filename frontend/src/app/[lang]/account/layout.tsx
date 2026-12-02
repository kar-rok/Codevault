import { AccountNav } from "@/components/account/AccountNav";
import { accountContext } from "./shared";

export default async function AccountLayout({
	children,
	params,
}: LayoutProps<"/[lang]/account">) {
	const { lang, t } = await accountContext(params);
	return (
		<main className="flex-1 bg-bg-1">
			<div className="flex w-full flex-col gap-6 page-x py-8 md:flex-row">
				<AccountNav labels={t.nav} lang={lang} />
				<section className="min-w-0 flex-1">{children}</section>
			</div>
		</main>
	);
}
