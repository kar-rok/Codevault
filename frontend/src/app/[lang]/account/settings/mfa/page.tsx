import { Power } from "lucide-react";
import { accountContext, PageHeader } from "../../shared";

// TODO(auth): two-factor (TOTP) is a Better Auth plugin, not yet enabled.
export default async function MfaPage({
	params,
}: PageProps<"/[lang]/account/settings/mfa">) {
	const { t } = await accountContext(params);
	return (
		<>
			<PageHeader section={t.nav.settings} title={t.mfaTitle} />
			<div className="flex items-center gap-4">
				<button
					type="button"
					disabled
					className="flex h-10 items-center gap-2 rounded-control border border-success px-6 text-sm text-success disabled:opacity-60"
				>
					<Power aria-hidden size={16} />
					{t.mfaTurnOn}
				</button>
				<p className="text-xs text-muted">{t.mfaNote}</p>
			</div>
		</>
	);
}
