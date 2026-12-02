import type { Dictionary } from "@/i18n/dictionaries";
import type { PricedLine } from "@/lib/cart/price";

// Red notes under a cart line: offer gone, or region lock.
export function LineNotes({
	line,
	labels,
}: {
	line: PricedLine;
	labels: Dictionary["cart"];
}) {
	if (!line.available) {
		return (
			<p className="text-xs font-bold text-danger">{labels.unavailable}</p>
		);
	}
	if (!line.compatible) {
		return (
			<p className="text-xs font-bold text-danger">{labels.incompatible}</p>
		);
	}
	return null;
}
