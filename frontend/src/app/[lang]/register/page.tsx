import { AuthPage } from "../login/AuthPage";

export default async function RegisterPage({
	params,
	searchParams,
}: PageProps<"/[lang]/register">) {
	const { lang } = await params;
	return AuthPage({ lang, search: await searchParams, mode: "register" });
}
