import { accountContext, Title } from "../shared";

export default async function SettingsPage({
	params,
}: PageProps<"/[lang]/account/settings">) {
	const { t, user } = await accountContext(params);
	return (
		<>
			<Title>{t.nav.settings}</Title>
			<p className="mb-4 text-muted">{t.settingsLead}</p>
			<dl className="grid max-w-md grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-control bg-surface p-4">
				<dt className="text-muted">{t.username}</dt>
				<dd>{user?.username}</dd>
				<dt className="text-muted">{t.email}</dt>
				<dd>{user?.email}</dd>
			</dl>
		</>
	);
}
