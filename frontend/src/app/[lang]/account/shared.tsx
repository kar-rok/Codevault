import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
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
	return { lang, t: dict.account, user };
}

export function Title({ children }: { children: React.ReactNode }) {
	return <h1 className="mb-4 text-2xl font-extrabold">{children}</h1>;
}

export function Empty({ children }: { children: React.ReactNode }) {
	return (
		<p className="rounded-control bg-surface p-8 text-center text-muted">
			{children}
		</p>
	);
}
