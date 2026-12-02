"use client";

import { CircleCheck, KeyRound, LoaderCircle, PackageOpen } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";
import { buttonClasses } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";

type Phase = "waiting" | "arranging" | "verify" | "verifying" | "ready";

type CompleteFlowProps = {
	lang: string;
	labels: Dictionary["checkout"]["complete"];
	/** The order's key cards, shown once the human check passes. */
	children?: ReactNode;
};

const STEP_MS = 1500;
const next: Partial<Record<Phase, Phase>> = {
	waiting: "arranging",
	arranging: "verify",
	verifying: "ready",
};

// Post-payment screens: loaders, a mock human check, then the order is ready.
// TODO(keys): real Turnstile.
export function CompleteFlow({ lang, labels, children }: CompleteFlowProps) {
	const [phase, setPhase] = useState<Phase>("waiting");

	useEffect(() => {
		const to = next[phase];
		if (!to) return;
		const id = setTimeout(() => setPhase(to), STEP_MS);
		return () => clearTimeout(id);
	}, [phase]);

	if (phase === "waiting" || phase === "arranging") {
		return (
			<div aria-live="polite" className="flex flex-col items-center gap-3">
				{phase === "waiting" ? (
					<LoaderCircle
						aria-hidden="true"
						className="size-12 animate-spin text-primary"
					/>
				) : (
					<PackageOpen aria-hidden="true" className="size-12 text-primary" />
				)}
				<p className="text-xl font-bold">
					{phase === "waiting" ? labels.waiting : labels.arranging}
				</p>
				{phase === "arranging" && (
					<p className="text-muted">{labels.arrangingText}</p>
				)}
			</div>
		);
	}

	if (phase === "ready") {
		return (
			<div aria-live="polite" className="flex flex-col items-center gap-3">
				<CircleCheck aria-hidden="true" className="size-12 text-success" />
				<p className="text-xl font-bold">{labels.ready}</p>
				<p className="text-muted">{labels.readyText}</p>
				{children}
				<Link
					href={`/${lang}/account/keys`}
					className={buttonClasses("primary", "md", "mt-2 gap-2")}
				>
					<KeyRound aria-hidden="true" className="size-4" />
					{labels.keys}
				</Link>
			</div>
		);
	}

	return (
		<div aria-live="polite" className="flex flex-col items-center gap-4">
			<p className="text-xl font-bold">{labels.getProduct}</p>
			<p className="text-muted">{labels.human}</p>
			<label className="flex w-72 items-center gap-3 rounded border border-surface-2 bg-bg-1 p-4 text-sm">
				<input
					type="checkbox"
					checked={phase === "verifying"}
					disabled={phase === "verifying"}
					onChange={() => setPhase("verifying")}
					className="size-5 accent-success"
				/>
				{labels.verify}
			</label>
			{phase === "verifying" && (
				<p className="flex items-center gap-2 text-sm text-muted">
					<LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
					{labels.verifying}
				</p>
			)}
		</div>
	);
}
