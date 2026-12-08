import { unlinkProviderAction } from "@/app/actions/connected-apps";
import { ConnectProviderButton } from "@/components/account/ConnectProviderButton";
import { Button } from "@/components/ui/Button";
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
					{providers.map((p) => {
						const name = PROVIDER_NAMES[p];
						const accountId = linked.get(p);
						return (
							<li
								key={p}
								aria-label={name}
								className="flex items-center justify-between gap-4 rounded-control bg-card px-5 py-4"
							>
								<div>
									<p className="font-bold">{name}</p>
									{accountId && (
										<p className="text-xs text-success">{t.connected}</p>
									)}
								</div>
								{accountId ? (
									<form action={unlinkProviderAction}>
										<input type="hidden" name="accountId" value={accountId} />
										<Button
											type="submit"
											variant="outline"
											size="sm"
											aria-label={`${t.disconnect} ${name}`}
										>
											{t.disconnect}
										</Button>
									</form>
								) : (
									<ConnectProviderButton
										provider={p}
										name={name}
										label={t.connect}
										callbackURL={callbackURL}
										disabled={user.demo}
									/>
								)}
							</li>
						);
					})}
				</ul>
			)}
		</>
	);
}
