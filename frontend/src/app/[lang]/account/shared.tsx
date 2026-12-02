import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "@/i18n/dictionaries";
import { getSession } from "@/lib/auth/session";

// The layout already guards; pages still need the dictionary and user.
export async function accountContext(params: Promise<{ lang: string }>) {
	const { lang } = await params;
	if (!hasLocale(lang)) notFound();
	const [dict, user] = await Promise.all([getDictionary(lang), getSession()]);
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
