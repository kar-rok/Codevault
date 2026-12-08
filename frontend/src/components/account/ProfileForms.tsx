"use client";

import { useActionState, useOptimistic, useState } from "react";
import { type NameState, updateNameAction } from "@/app/actions/account";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { PendingLabel } from "@/components/ui/PendingLabel";
import type { Dictionary } from "@/i18n/dictionaries";
import { uploadAvatar } from "@/lib/assets/avatar";

type Labels = Dictionary["account"];

// Avatar, name and their forms: a saved name shows at once, before the
// server confirms it (and again as it was if the save fails).
export function ProfileCard({
	t,
	name,
	image,
}: {
	t: Labels;
	name: string;
	image: string | null;
}) {
	const [shownName, showName] = useOptimistic(name);
	return (
		<div className="flex items-start gap-4">
			<Avatar name={shownName} image={image} size="lg" />
			<div className="flex min-w-0 flex-1 flex-col gap-4">
				<p className="truncate text-lg font-bold">{shownName}</p>
				<NameForm t={t} name={name} onSave={showName} />
				<AvatarForm t={t} />
			</div>
		</div>
	);
}

export function NameForm({
	t,
	name,
	onSave,
}: {
	t: Labels;
	name: string;
	/** Shows the new name before the server confirms it. */
	onSave?: (name: string) => void;
}) {
	const [state, action, pending] = useActionState<NameState, FormData>(
		(prev, form) => {
			const next = String(form.get("name") ?? "").trim();
			if (next) onSave?.(next);
			return updateNameAction(prev, form);
		},
		{},
	);
	return (
		<form action={action} className="flex flex-col gap-2">
			<label htmlFor="display-name" className="text-xs text-muted">
				{t.displayName}
			</label>
			<div className="flex gap-2">
				<input
					id="display-name"
					name="name"
					required
					maxLength={64}
					defaultValue={name}
					className="h-9 min-w-0 flex-1 rounded-control border border-white/30 bg-bg-2 px-3 text-sm"
				/>
				<Button type="submit" size="sm" disabled={pending}>
					<PendingLabel
						pending={pending}
						label={t.save}
						pendingLabel={t.saving}
					/>
				</Button>
			</div>
			{state.ok && !pending && (
				<p role="status" className="text-xs text-success">
					{t.saved}
				</p>
			)}
			{state.error && (
				<p role="alert" className="text-xs text-danger">
					{state.error === "invalid" ? t.nameInvalid : t.actionFailed}
				</p>
			)}
		</form>
	);
}

type AvatarError = keyof Labels["avatarErrors"];

// The action re-renders the page (header avatar included) on success.
export function AvatarForm({ t }: { t: Labels }) {
	const [error, setError] = useState<AvatarError | null>(null);
	const [pending, setPending] = useState(false);
	async function upload(form: FormData) {
		setPending(true);
		setError(null);
		const res = await uploadAvatar(form);
		setPending(false);
		if (!res.ok) setError(res.error);
	}
	return (
		<form action={upload} className="flex flex-col gap-2">
			<label htmlFor="avatar-file" className="text-xs text-muted">
				{t.avatarUpload}
			</label>
			<div className="flex gap-2">
				<input
					id="avatar-file"
					name="avatar"
					type="file"
					required
					accept="image/jpeg,image/png,image/webp"
					className="min-w-0 flex-1 text-sm"
				/>
				<Button type="submit" size="sm" disabled={pending}>
					<PendingLabel
						pending={pending}
						label={t.save}
						pendingLabel={t.saving}
					/>
				</Button>
			</div>
			{error && (
				<p role="alert" className="text-xs text-danger">
					{t.avatarErrors[error]}
				</p>
			)}
		</form>
	);
}
