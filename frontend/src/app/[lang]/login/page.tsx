import { AuthPage } from "./AuthPage";

export default async function LoginPage({
	params,
	searchParams,
}: PageProps<"/[lang]/login">) {
	const { lang } = await params;
	return AuthPage({ lang, search: await searchParams, mode: "login" });
}
