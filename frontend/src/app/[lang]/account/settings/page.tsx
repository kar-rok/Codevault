import { CircleCheck, Pencil } from "lucide-react";
import { accountContext, Card, PageHeader } from "../shared";

function Field({ label, value }: { label: string; value: string }) {
	return (
		<div>
			<p className="text-xs text-muted">{label}</p>
			<p className="text-sm">{value}</p>
		</div>
	);
}

// TODO(auth): editable profile (Better Auth updateUser), not yet enabled.
export default async function PersonalInfoPage({
	params,
}: PageProps<"/[lang]/account/settings">) {
	const { t, user } = await accountContext(params);
	const edit = (
		<button
			type="button"
			disabled
			aria-label={t.edit}
			className="text-muted disabled:opacity-60"
		>
			<Pencil aria-hidden size={16} />
		</button>
	);
	return (
		<>
			<PageHeader section={t.nav.settings} title={t.nav.personal} />
			<div className="flex max-w-3xl flex-col gap-4">
				<Card title={t.username} action={edit}>
					<p className="text-sm">{user.name}</p>
				</Card>
				<Card title={t.personalDetails} action={edit}>
					<div className="grid grid-cols-2 gap-4">
						<Field label={t.email} value={user.email} />
						<Field label={t.phone} value="-" />
					</div>
				</Card>
				<Card title={t.invoiceDetails} action={edit}>
					<div className="grid grid-cols-2 gap-4">
						<Field label={t.vatId} value="-" />
						<Field label={t.companyId} value="-" />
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
