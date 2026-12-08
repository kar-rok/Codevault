"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { type NameState, updateNameAction } from "@/app/actions/account";
import { Button } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";
import { uploadAvatar } from "@/lib/assets/avatar";

type Labels = Dictionary["account"];

export function NameForm({ t, name }: { t: Labels; name: string }) {
	const [state, action, pending] = useActionState<NameState, FormData>(
		updateNameAction,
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
					{t.save}
				</Button>
			</div>
			{state.ok && (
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

export function AvatarForm({ t }: { t: Labels }) {
	const router = useRouter();
	const [error, setError] = useState<AvatarError | null>(null);
	const [pending, setPending] = useState(false);
	async function upload(form: FormData) {
		setPending(true);
		setError(null);
		const res = await uploadAvatar(form);
		setPending(false);
		if (res.ok) router.refresh();
		else setError(res.error);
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
					{t.save}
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
