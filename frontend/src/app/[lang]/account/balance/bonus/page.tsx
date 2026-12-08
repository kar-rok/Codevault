import { notFound, redirect } from "next/navigation";
import { hasLocale } from "@/i18n/dictionaries";

// Bonus folded into cashback; old links land there.
export default async function BonusPage({
	params,
}: PageProps<"/[lang]/account/balance/bonus">) {
	const { lang } = await params;
	if (!hasLocale(lang)) notFound();
	redirect(`/${lang}/account/balance/cashback`);
}
