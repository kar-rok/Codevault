import { notFound, redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/LoginForm";
import { getDictionary, hasLocale } from "@/i18n/dictionaries";
import { authEnv, enabledProviders } from "@/lib/auth/auth-env";
import { safeNext } from "@/lib/auth/next-path";
import { getSession } from "@/lib/auth/session";

type Search = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) =>
	Array.isArray(v) ? v[0] : v;

// Shared by /login and /register: both send a magic link.
export async function AuthPage({
	lang,
	search,
	mode,
}: {
	lang: string;
	search: Search;
	mode: "login" | "register";
}) {
	if (!hasLocale(lang)) notFound();
	const next = first(search.next);
	if (await getSession()) redirect(safeNext(lang, next));
	const raw = first(search.error);
	const error =
		raw === "email" || raw === "link" || raw === "oauth" ? raw : undefined;
	const dict = await getDictionary(lang);
	const env = authEnv(process.env);
	return (
		<main className="flex flex-1 items-center bg-bg-1 page-x py-12">
			<LoginForm
				labels={dict.auth}
				lang={lang}
				mode={mode}
				next={next ? safeNext(lang, next) : undefined}
				error={error}
				turnstileSiteKey={env.turnstileSiteKey}
				providers={enabledProviders(env)}
			/>
		</main>
	);
}
