import { TwoFactorSettings } from "@/components/account/TwoFactorSettings";
import { currentSession } from "@/lib/auth/session";
import { accountContext, PageHeader } from "../../shared";

export default async function MfaPage({
	params,
}: PageProps<"/[lang]/account/settings/mfa">) {
	const { t } = await accountContext(params);
	const enabled = Boolean((await currentSession())?.user.twoFactorEnabled);
	return (
		<>
			<PageHeader section={t.nav.settings} title={t.mfaTitle} />
			<TwoFactorSettings enabled={enabled} labels={t} />
		</>
	);
}
