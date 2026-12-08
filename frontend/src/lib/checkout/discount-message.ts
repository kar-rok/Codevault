import type { Dictionary } from "@/i18n/dictionaries";
import { formatEur } from "@/lib/catalog/format";

type Refusal = "unknown" | "expired" | "min_purchase" | "used" | "failed";

// Why a discount code doesn't apply, in the buyer's words.
export function discountMessage(
	labels: Dictionary["checkout"],
	reason: Refusal,
	minPurchaseCents: number,
): string {
	switch (reason) {
		case "unknown":
			return labels.discountUnknown;
		case "expired":
			return labels.discountExpired;
		case "min_purchase":
			return labels.discountMinPurchase.replace(
				"{amount}",
				formatEur(minPurchaseCents),
			);
		case "used":
			return labels.discountUsed;
		case "failed":
			return labels.discountFailed;
	}
}
