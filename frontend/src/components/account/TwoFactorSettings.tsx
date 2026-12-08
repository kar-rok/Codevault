"use client";

import { Power } from "lucide-react";
import { useRouter } from "next/navigation";
import {
	type FormEvent,
	startTransition,
	useOptimistic,
	useState,
} from "react";
import { Button } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";
import { authClient } from "@/lib/auth/auth-client";
import { QrCode } from "./QrCode";

type Labels = Dictionary["account"];
type Step =
	| { kind: "idle" }
	| { kind: "scan"; totpURI: string; backupCodes: string[] }
	| { kind: "backup"; backupCodes: string[] };

// Enable: the plugin stores an unverified secret and returns its otpauth URI
// and backup codes. A valid code from the app confirms it and turns 2FA on;
// only then are the backup codes shown, once. Turning it off flips the
// switch at once and back if the server refuses. The session's 2FA flag
// changed either way, so the page is refreshed from the server too.
export function TwoFactorSettings({
	enabled: server,
	labels,
}: {
	enabled: boolean;
	labels: Labels;
}) {
	const router = useRouter();
	const [step, setStep] = useState<Step>({ kind: "idle" });
	const [pending, setPending] = useState(false);
	const [error, setError] = useState(false);
	// The last state this page set, until the server's own (refresh) arrives.
	const [local, setLocal] = useState({ from: server, on: server });
	const confirmed = local.from === server ? local.on : server;
	const [enabled, showEnabled] = useOptimistic(confirmed);
	const settle = (on: boolean) => {
		setLocal({ from: server, on });
		router.refresh();
	};

	async function run<T>(
		call: () => Promise<{ data: T | null; error: unknown }>,
		then: (data: T) => void,
	) {
		setPending(true);
		setError(false);
		const { data, error: refused } = await call();
		setPending(false);
		if (refused || !data) setError(true);
		else then(data);
	}

	const turnOn = () =>
		run(
			() => authClient.twoFactor.enable({}),
			// TOTP is the only method configured, so the answer carries the URI.
			(d) => {
				if ("totpURI" in d)
					setStep({
						kind: "scan",
						totpURI: d.totpURI,
						backupCodes: d.backupCodes,
					});
				else setError(true);
			},
		);

	const turnOff = () =>
		startTransition(async () => {
			showEnabled(false);
			setError(false);
			const { error: refused } = await authClient.twoFactor.disable({});
			startTransition(() => {
				if (refused) setError(true);
				else settle(false);
			});
		});

	function confirm(event: FormEvent<HTMLFormElement>, backupCodes: string[]) {
		event.preventDefault();
		const code = String(new FormData(event.currentTarget).get("code") ?? "")
			.replace(/\s+/g, "")
			.trim();
		run(
			() => authClient.twoFactor.verifyTotp({ code }),
			() => setStep({ kind: "backup", backupCodes }),
		);
	}

	const alert = error && (
		<p
			role="alert"
			className="mb-4 rounded-control bg-danger/15 p-3 text-sm text-danger"
		>
			{labels.mfaError}
		</p>
	);

	if (step.kind === "scan") {
		const secret = new URL(step.totpURI).searchParams.get("secret") ?? "";
		return (
			<div className="max-w-md">
				{alert}
				<p className="mb-4 text-sm">{labels.mfaScan}</p>
				<QrCode value={step.totpURI} label={labels.mfaTitle} />
				<p className="mt-4 text-xs text-muted">{labels.mfaKey}</p>
				<p className="mb-4 break-all font-mono text-sm">{secret}</p>
				<form
					onSubmit={(e) => confirm(e, step.backupCodes)}
					className="flex flex-col gap-3"
				>
					<label htmlFor="mfa-code" className="text-sm font-bold">
						{labels.mfaCode}
					</label>
					<input
						id="mfa-code"
						name="code"
						required
						autoComplete="one-time-code"
						inputMode="numeric"
						maxLength={7}
						className="h-10 rounded-control border border-white/20 bg-bg-1 px-3 tracking-widest"
					/>
					<div className="flex gap-3">
						<Button type="submit" disabled={pending}>
							{labels.mfaConfirm}
						</Button>
						<Button
							variant="outline"
							onClick={() => {
								setStep({ kind: "idle" });
								setError(false);
							}}
						>
							{labels.mfaCancel}
						</Button>
					</div>
				</form>
			</div>
		);
	}

	if (step.kind === "backup") {
		return (
			<div className="max-w-md">
				<h2 className="mb-2 text-xs font-extrabold uppercase tracking-wide">
					{labels.mfaBackupTitle}
				</h2>
				<p className="mb-4 text-sm text-muted">{labels.mfaBackupNote}</p>
				<ul className="mb-4 grid grid-cols-2 gap-2 font-mono text-sm">
					{step.backupCodes.map((c) => (
						<li key={c}>{c}</li>
					))}
				</ul>
				<Button
					onClick={() => {
						setStep({ kind: "idle" });
						settle(true);
					}}
				>
					{labels.mfaDone}
				</Button>
			</div>
		);
	}

	return (
		<div className="max-w-md">
			{alert}
			<div className="flex items-center gap-4">
				<button
					type="button"
					disabled={pending}
					onClick={enabled ? turnOff : turnOn}
					className={`flex h-10 items-center gap-2 rounded-control border px-6 text-sm disabled:opacity-60 ${
						enabled
							? "border-danger text-danger"
							: "border-success text-success"
					}`}
				>
					<Power aria-hidden size={16} />
					{enabled ? labels.mfaTurnOff : labels.mfaTurnOn}
				</button>
				<p className="text-xs text-muted">
					{enabled ? labels.mfaOn : labels.mfaNote}
				</p>
			</div>
		</div>
	);
}
