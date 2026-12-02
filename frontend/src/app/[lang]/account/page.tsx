import { accountContext, Title } from "./shared";

export default async function AccountOverview({
	params,
}: PageProps<"/[lang]/account">) {
	const { t, user } = await accountContext(params);
	return (
		<>
			<Title>
				{t.overviewTitle.replace("{username}", user?.username ?? "")}
			</Title>
			<p className="text-muted">
				{t.overviewEmail.replace("{email}", user?.email ?? "")}
			</p>
		</>
	);
}
