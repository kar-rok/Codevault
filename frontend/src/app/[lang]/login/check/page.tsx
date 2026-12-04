import Link from "next/link";
import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "@/i18n/dictionaries";

export default async function CheckInboxPage({
	params,
}: PageProps<"/[lang]/login/check">) {
	const { lang } = await params;
	if (!hasLocale(lang)) notFound();
	const { auth } = await getDictionary(lang);
	return (
		<main className="flex flex-1 items-center bg-bg-1 page-x py-12">
			<div className="mx-auto w-full max-w-sm rounded-control bg-surface p-6 text-center">
				<h1 className="mb-3 text-2xl font-extrabold">{auth.checkTitle}</h1>
				<p className="mb-2 text-sm">{auth.checkBody}</p>
				<p className="mb-2 text-xs text-muted">{auth.checkDemo}</p>
				{process.env.NODE_ENV !== "production" && (
					<p className="mb-4 text-xs text-muted">{auth.checkDev}</p>
				)}
				<Link href={`/${lang}/login`} className="text-sm underline">
					{auth.back}
				</Link>
			</div>
		</main>
	);
}
