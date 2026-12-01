import { ShieldCheck } from "lucide-react";
import type { Dictionary } from "@/i18n/dictionaries";

// Static mock: real ratings are out of scope.
export function TrustBadges({ labels }: { labels: Dictionary["product"] }) {
	return (
		<ul className="flex flex-col gap-2 text-sm">
			<li className="flex items-center gap-2">
				<ShieldCheck aria-hidden="true" className="size-4 text-success" />
				{labels.scamadviser}
			</li>
		</ul>
	);
}
