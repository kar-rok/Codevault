"use client";

import { CircleCheck, KeyRound, LoaderCircle, PackageOpen } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { verifyHuman } from "@/app/actions/human";
import { finishCheckout } from "@/app/actions/pay";
import { Turnstile } from "@/components/auth/Turnstile";
import { buttonClasses } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";

type Phase = "waiting" | "arranging" | "verify" | "verifying" | "ready";

type CompleteFlowProps = {
	lang: string;
	labels: Dictionary["checkout"]["complete"];
	/** The paid order: clears this browser's cart and hold if it just paid it. */
	orderId: string;
	siteKey: string;
	/** The server saw a valid human cookie for this order. */
	verified: boolean;
	/** The order's key cards; the server sends them only once verified. */
	children?: ReactNode;
};

const STEP_MS = 1500;
const next: Partial<Record<Phase, Phase>> = {
	waiting: "arranging",
	arranging: "verify",
};

// Post-payment screens: loaders, Turnstile, then the order is ready. The
// check is enforced on the server: keys only arrive with its cookie.
export function CompleteFlow({
	lang,
	labels,
	orderId,
	siteKey,
	verified,
	children,
}: CompleteFlowProps) {
	const router = useRouter();
	const [step, setPhase] = useState<Phase>("waiting");
	const [failed, setFailed] = useState(false);
	const [attempt, setAttempt] = useState(0);
	const phase: Phase =
		verified && (step === "verify" || step === "verifying") ? "ready" : step;

	// Stripe returns here, not to an action, so the cart is cleared from here.
	useEffect(() => {
		finishCheckout(orderId);
	}, [orderId]);

	async function check(token: string) {
		setPhase("verifying");
		setFailed(false);
		const { ok } = await verifyHuman(orderId, token);
		if (ok) {
			router.refresh();
			return;
		}
		setFailed(true);
		setPhase("verify");
		setAttempt((n) => n + 1);
	}

	useEffect(() => {
		const to = next[step];
		if (!to) return;
		const id = setTimeout(() => setPhase(to), STEP_MS);
		return () => clearTimeout(id);
	}, [step]);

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
			{/* A new key gives a fresh challenge after a refused token. */}
			<Turnstile key={attempt} siteKey={siteKey} onToken={check} />
			{failed && (
				<p role="alert" className="text-sm text-danger">
					{labels.verifyFailed}
				</p>
			)}
			{phase === "verifying" && (
				<p className="flex items-center gap-2 text-sm text-muted">
					<LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
					{labels.verifying}
				</p>
			)}
		</div>
	);
}
