import { accountContext, Card, PageHeader } from "../shared";

// TODO(auth): read sign-ins from Better Auth sessions.
export default async function LoginHistoryPage({
	params,
}: PageProps<"/[lang]/account/login-history">) {
	const { t } = await accountContext(params);
	return (
		<>
			<PageHeader section={t.nav.myAccount} title={t.nav.loginHistory} />
			<Card>
				<p className="mb-2 text-xs text-muted">{t.loginHistoryLead}</p>
				<p className="text-sm">{t.loginHistoryRow}</p>
			</Card>
		</>
	);
}
