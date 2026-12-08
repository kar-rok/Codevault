import { DeviceList } from "@/components/account/DeviceList";
import { listDevices } from "@/lib/auth/devices";
import { accountContext, Card, PageHeader } from "../shared";

export default async function LoginHistoryPage({
	params,
}: PageProps<"/[lang]/account/login-history">) {
	const { t } = await accountContext(params);
	const devices = await listDevices();
	return (
		<>
			<PageHeader section={t.nav.myAccount} title={t.nav.loginHistory} />
			<Card>
				<p className="mb-4 text-xs text-muted">{t.loginHistoryLead}</p>
				<DeviceList devices={devices} t={t} />
			</Card>
		</>
	);
}
