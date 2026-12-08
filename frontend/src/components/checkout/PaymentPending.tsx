"use client";

import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries";

const POLL_MS = 3000;
const GIVE_UP_MS = 60_000;

type PaymentPendingProps = {
	labels: Dictionary["checkout"]["complete"];
};

// A payment the provider hasn't confirmed yet: re-renders the page every 3 s
// for up to a minute. After that the webhook settles it and emails the keys.
export function PaymentPending({ labels }: PaymentPendingProps) {
	const router = useRouter();
	const [waitedMs, setWaitedMs] = useState(0);
	const givenUp = waitedMs >= GIVE_UP_MS;

	useEffect(() => {
		if (givenUp) return;
		const id = setTimeout(() => {
			setWaitedMs((ms) => ms + POLL_MS);
			router.refresh();
		}, POLL_MS);
		return () => clearTimeout(id);
	}, [givenUp, router]);

	return (
		<div aria-live="polite" className="flex flex-col items-center gap-3">
			{!givenUp && (
				<LoaderCircle
					aria-hidden="true"
					className="size-12 animate-spin text-primary"
				/>
			)}
			<p className="text-xl font-bold">{labels.pending}</p>
			<p className="text-muted">
				{givenUp ? labels.pendingSlow : labels.pendingText}
			</p>
		</div>
	);
}
