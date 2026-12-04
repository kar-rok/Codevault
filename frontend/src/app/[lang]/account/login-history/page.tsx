import { revokeDeviceAction } from "@/app/actions/sessions";
import { Button } from "@/components/ui/Button";
import { isDemoEmail } from "@/lib/auth/demo-account";
import { listDevices } from "@/lib/auth/devices";
import { getSession } from "@/lib/auth/session";
import { accountContext, Card, PageHeader } from "../shared";

export default async function LoginHistoryPage({
	params,
}: PageProps<"/[lang]/account/login-history">) {
	const { t } = await accountContext(params);
	const [devices, user] = await Promise.all([listDevices(), getSession()]);
	const shared = user ? isDemoEmail(user.email) : false;
	return (
		<>
			<PageHeader section={t.nav.myAccount} title={t.nav.loginHistory} />
			<Card>
				<p className="mb-4 text-xs text-muted">
					{shared ? t.loginHistoryShared : t.loginHistoryLead}
				</p>
				<ul className="divide-y divide-white/15">
					{devices.map((d) => (
						<li
							key={d.id}
							className="flex items-center justify-between gap-4 py-3"
						>
							<div className="min-w-0 text-sm">
								<p className="font-bold">
									{d.createdAt.slice(0, 16).replace("T", " ")}
									{d.current && (
										<span className="ml-2 text-success">
											{t.loginHistoryThisDevice}
										</span>
									)}
								</p>
								<p className="truncate text-xs text-muted">
									{d.ipAddress || t.loginHistoryUnknown} ·{" "}
									{d.userAgent || t.loginHistoryUnknown}
								</p>
							</div>
							{!d.current && !shared && (
								<form action={revokeDeviceAction}>
									<input type="hidden" name="id" value={d.id} />
									<Button type="submit" variant="outline" size="sm">
										{t.loginHistoryRevoke}
									</Button>
								</form>
							)}
						</li>
					))}
				</ul>
			</Card>
		</>
	);
}
