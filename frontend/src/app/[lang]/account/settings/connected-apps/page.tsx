import { accountContext, PageHeader } from "../../shared";

// TODO(auth): social sign-in is a Better Auth plugin, not yet enabled.
const PROVIDERS = [
	"Facebook",
	"X",
	"Steam",
	"Google",
	"Twitch",
	"Discord",
	"Apple",
];

export default async function ConnectedAppsPage({
	params,
}: PageProps<"/[lang]/account/settings/connected-apps">) {
	const { t } = await accountContext(params);
	return (
		<>
			<PageHeader section={t.nav.settings} title={t.nav.connectedApps} />
			<ul className="flex max-w-3xl flex-col gap-3">
				{PROVIDERS.map((p) => (
					<li
						key={p}
						className="flex items-center justify-between gap-4 rounded-control bg-card px-5 py-4"
					>
						<div>
							<p className="font-bold">{p}</p>
							{p === "Steam" && (
								<p className="text-xs text-muted">{t.steamNote}</p>
							)}
						</div>
						<button
							type="button"
							disabled
							aria-label={`${t.connect} ${p}`}
							className="h-9 rounded-control bg-surface-2 px-8 text-sm font-bold disabled:opacity-60"
						>
							{t.connect}
						</button>
					</li>
				))}
			</ul>
		</>
	);
}
