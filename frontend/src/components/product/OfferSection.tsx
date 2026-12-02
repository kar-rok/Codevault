import { useId } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { OfferView } from "@/lib/catalog/types";
import { OfferCard } from "./OfferCard";

type OfferSectionProps = {
	slug: string;
	title: string;
	offers: OfferView[];
	labels: Dictionary["product"];
	featured?: boolean;
};

export function OfferSection({
	slug,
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
				{offers.map((offer) => (
					// Seller names are unique (sellers_name_key).
					<li key={offer.sellerName}>
						<OfferCard
							slug={slug}
							offer={offer}
							labels={labels}
							featured={featured}
						/>
					</li>
				))}
			</ul>
		</section>
	);
}
