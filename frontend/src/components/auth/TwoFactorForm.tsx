"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { buttonClasses } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";
import { authClient } from "@/lib/auth/auth-client";

// The second step of a challenged sign-in. The signed two_factor cookie set
// by the challenge identifies the pending sign-in; a valid code turns it
// into a session.
export function TwoFactorForm({
	labels,
	lang,
	next,
}: {
	labels: Dictionary["auth"];
	lang: string;
	next: string;
}) {
	const router = useRouter();
	const [backup, setBackup] = useState(false);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState(false);

	async function verify(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setPending(true);
		const code = String(new FormData(event.currentTarget).get("code") ?? "")
			.replace(/\s+/g, "")
			.trim();
		const { error: refused } = backup
			? await authClient.twoFactor.verifyBackupCode({ code })
			: await authClient.twoFactor.verifyTotp({ code });
		if (refused) {
			setPending(false);
			setError(true);
			return;
		}
		router.push(next);
		router.refresh();
	}

	return (
		<div className="mx-auto w-full max-w-sm rounded-control bg-surface p-6">
			<h1 className="mb-2 text-2xl font-extrabold">{labels.twoFactorTitle}</h1>
			<p className="mb-6 text-sm text-muted">
				{backup ? labels.twoFactorBackupLead : labels.twoFactorLead}
			</p>
			{error && (
				<p
					role="alert"
					className="mb-4 rounded-control bg-danger/15 p-3 text-sm text-danger"
				>
					{labels.twoFactorError}
				</p>
			)}
			<form onSubmit={verify} className="flex flex-col gap-3">
				<label htmlFor="two-factor-code" className="text-sm font-bold">
					{labels.twoFactorCode}
				</label>
				<input
					key={backup ? "backup" : "totp"}
					id="two-factor-code"
					name="code"
					required
					autoComplete="one-time-code"
					inputMode={backup ? "text" : "numeric"}
					pattern={backup ? undefined : "[0-9 ]{6,7}"}
					maxLength={backup ? 32 : 7}
					className="h-10 rounded-control border border-white/20 bg-bg-1 px-3 tracking-widest"
				/>
				<button
					type="submit"
					disabled={pending}
					className={buttonClasses("primary", "md", "w-full")}
				>
					{labels.twoFactorVerify}
				</button>
			</form>
			<button
				type="button"
				onClick={() => {
					setBackup(!backup);
					setError(false);
				}}
				className="mt-4 block w-full text-center text-sm underline"
			>
				{backup ? labels.twoFactorUseApp : labels.twoFactorUseBackup}
			</button>
			<Link
				href={`/${lang}/login`}
				className="mt-2 block text-center text-sm underline"
			>
				{labels.back}
			</Link>
		</div>
	);
}
