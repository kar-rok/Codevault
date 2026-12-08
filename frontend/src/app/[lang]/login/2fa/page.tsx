import { notFound, redirect } from "next/navigation";
import { TwoFactorForm } from "@/components/auth/TwoFactorForm";
import { getDictionary, hasLocale } from "@/i18n/dictionaries";
import { safeNext } from "@/lib/auth/next-path";
import { getSession } from "@/lib/auth/session";

export default async function TwoFactorPage({
	params,
	searchParams,
}: PageProps<"/[lang]/login/2fa">) {
	const { lang } = await params;
	if (!hasLocale(lang)) notFound();
	const raw = (await searchParams).next;
	const next = safeNext(lang, Array.isArray(raw) ? raw[0] : raw);
	if (await getSession()) redirect(next);
	const dict = await getDictionary(lang);
	return (
		<main className="flex flex-1 items-center bg-bg-1 page-x py-12">
			<TwoFactorForm labels={dict.auth} lang={lang} next={next} />
		</main>
	);
}
