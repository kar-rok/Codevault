"use client";

import { useActionState } from "react";
import { type ApplyResult, applyDiscount } from "@/app/actions/discount";
import { buttonClasses } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";
import { discountMessage } from "@/lib/checkout/discount-message";

// Applies a code; an accepted one comes back as the page's applied state.
export function DiscountForm({ labels }: { labels: Dictionary["checkout"] }) {
	const [result, apply, pending] = useActionState<ApplyResult | null, FormData>(
		applyDiscount,
		null,
	);
	return (
		<form action={apply} className="mt-3 flex flex-col gap-2">
			<div className="flex gap-2">
				<input
					name="code"
					required
					maxLength={32}
					autoComplete="off"
					aria-label={labels.discountInput}
					placeholder={labels.discountInput}
					className="w-full rounded-control bg-bg-1 px-3 text-sm"
				/>
				<button
					type="submit"
					disabled={pending}
					className={buttonClasses("outline")}
				>
					{labels.apply}
				</button>
			</div>
			{result && result.reason !== "" && (
				<p role="alert" className="text-xs text-danger">
					{discountMessage(labels, result.reason, result.minPurchaseCents)}
				</p>
			)}
		</form>
	);
}
