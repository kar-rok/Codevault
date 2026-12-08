import { CircleCheck } from "lucide-react";
import { AvatarForm, NameForm } from "@/components/account/ProfileForms";
import { Avatar } from "@/components/ui/Avatar";
import { currentSession } from "@/lib/auth/session";
import { accountContext, Card, PageHeader } from "../shared";

function Field({ label, value }: { label: string; value: string }) {
	return (
		<div>
			<p className="text-xs text-muted">{label}</p>
			<p className="text-sm">{value}</p>
		</div>
	);
}

export default async function PersonalInfoPage({
	params,
}: PageProps<"/[lang]/account/settings">) {
	const { t, user } = await accountContext(params);
	const image = (await currentSession())?.user.image ?? null;
	return (
		<>
			<PageHeader section={t.nav.settings} title={t.nav.personal} />
			<div className="flex max-w-3xl flex-col gap-4">
				<Card title={t.username}>
					<div className="flex items-start gap-4">
						<Avatar name={user.name} image={image} size="lg" />
						<div className="flex min-w-0 flex-1 flex-col gap-4">
							<NameForm t={t} name={user.name} />
							<AvatarForm t={t} />
						</div>
					</div>
				</Card>
				<Card title={t.personalDetails}>
					<div className="grid grid-cols-2 gap-4">
						<Field label={t.email} value={user.email} />
						<Field label={t.phone} value="-" />
					</div>
				</Card>
				<Card title={t.verification}>
					<p className="flex items-center gap-2 rounded-control bg-success/15 p-3 text-sm">
						<CircleCheck aria-hidden size={18} className="text-success" />
						{t.verified}
					</p>
				</Card>
			</div>
		</>
	);
}
