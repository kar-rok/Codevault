import { buttonClasses } from "@/components/ui/Button";
import { accountContext, Title } from "../../shared";

// TODO(auth): link accounts via Better Auth social providers.
const PROVIDERS = ["Google", "Discord", "Steam", "Apple"];

export default async function ConnectedAppsPage({
	params,
}: PageProps<"/[lang]/account/settings/connected-apps">) {
	const { t } = await accountContext(params);
	return (
		<>
			<Title>{t.nav.connectedApps}</Title>
			<p className="mb-4 text-muted">{t.connectedLead}</p>
			<ul className="flex max-w-md flex-col gap-2">
				{PROVIDERS.map((p) => (
					<li
						key={p}
						className="flex items-center justify-between rounded-control bg-surface p-3"
					>
						<span>{p}</span>
						<button
							type="button"
							disabled
							aria-label={`${t.connect} ${p}`}
							className={buttonClasses("outline", "sm")}
						>
							{t.connect}
						</button>
					</li>
				))}
			</ul>
		</>
	);
}
