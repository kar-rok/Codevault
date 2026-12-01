import { useId } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { OfferView } from "@/lib/catalog/types";
import { OfferCard } from "./OfferCard";

type OfferSectionProps = {
	title: string;
	offers: OfferView[];
	labels: Dictionary["product"];
	featured?: boolean;
};

export function OfferSection({
	title,
	offers,
	labels,
	featured,
}: OfferSectionProps) {
	const headingId = useId();
	if (offers.length === 0) return null;
	return (
		<section aria-labelledby={headingId} className="flex flex-col gap-3">
			<h2 id={headingId} className="text-xl font-extrabold">
				{title}
			</h2>
			<ul className="flex flex-col gap-2">
				{offers.map((offer, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: seller names aren't unique; the list is server-rendered and never reorders.
					<li key={`${i}-${offer.sellerName}`}>
						<OfferCard offer={offer} labels={labels} featured={featured} />
					</li>
				))}
			</ul>
		</section>
	);
}
