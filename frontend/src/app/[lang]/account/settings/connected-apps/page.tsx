import { ConnectedAppRow } from "@/components/account/ConnectedAppRow";
import { authEnv, enabledProviders } from "@/lib/auth/auth-env";
import { authStoreClient } from "@/lib/grpc/client";
import { accountContext, Card, PageHeader } from "../../shared";

const PROVIDER_NAMES = { github: "GitHub", google: "Google" } as const;

export default async function ConnectedAppsPage({
	params,
}: PageProps<"/[lang]/account/settings/connected-apps">) {
	const { lang, t, user } = await accountContext(params);
	const providers = enabledProviders(authEnv(process.env));
	const { accounts } = await authStoreClient().listAccounts({
		userId: user.id,
	});
	// Only the row id leaves this page: never tokens.
	const linked = new Map(accounts.map((a) => [a.providerId, a.id]));
	const callbackURL = `/${lang}/account/settings/connected-apps`;
	return (
		<>
			<PageHeader section={t.nav.settings} title={t.nav.connectedApps} />
			<p className="mb-4 max-w-3xl text-sm text-muted">
				{user.demo ? t.connectedAppsDemo : t.connectedAppsLead}
			</p>
			{providers.length === 0 ? (
				<Card className="max-w-3xl">
					<p className="text-sm text-muted">{t.connectedAppsNone}</p>
				</Card>
			) : (
				<ul className="flex max-w-3xl flex-col gap-3">
					{providers.map((p) => (
						<ConnectedAppRow
							key={p}
							provider={p}
							name={PROVIDER_NAMES[p]}
							accountId={linked.get(p) ?? null}
							t={t}
							callbackURL={callbackURL}
							demo={user.demo}
						/>
					))}
				</ul>
			)}
		</>
	);
}
