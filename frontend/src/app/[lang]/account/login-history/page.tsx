import { accountContext, Title } from "../shared";

// TODO(auth): read sign-ins from Better Auth sessions.
export default async function LoginHistoryPage({
	params,
}: PageProps<"/[lang]/account/login-history">) {
	const { t } = await accountContext(params);
	return (
		<>
			<Title>{t.nav.loginHistory}</Title>
			<p className="mb-4 text-muted">{t.loginHistoryLead}</p>
			<ul className="rounded-control bg-surface p-4">
				<li>{t.loginHistoryRow}</li>
			</ul>
		</>
	);
}
