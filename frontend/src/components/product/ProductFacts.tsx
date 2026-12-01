import {
	Ban,
	CircleCheck,
	Gamepad2,
	KeyRound,
	type LucideIcon,
	RotateCcw,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { ProductDetailView } from "@/lib/catalog/types";
import { countryName } from "./country";
import { RegionRestrictions } from "./RegionRestrictions";

type Fact = {
	icon: LucideIcon;
	title: string;
	note: ReactNode;
	tone?: "danger";
};

// Codevault's 2x2 grid beside the cover. Refund copy is mock: keys refund,
// top-ups don't.
export type Viewer = { lang: string; country: string };

export function ProductFacts({
	product,
	dict,
	viewer,
}: {
	product: ProductDetailView;
	dict: Dictionary;
	viewer: Viewer;
}) {
	const labels = dict.product;
	return (
		<div className="flex flex-col gap-4">
			<ul
				aria-label={labels.facts.label}
				className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2"
			>
				{facts(product, dict, viewer).map((fact) => (
					<FactItem key={fact.title} fact={fact} />
				))}
			</ul>
			<p className="border-t border-surface-2 pt-3 text-xs text-muted">
				{`${labels.worksOn} ${labels.worksOnPlatforms[product.platform]}`}
			</p>
		</div>
	);
}

function FactItem({ fact }: { fact: Fact }) {
	const Icon = fact.icon;
	return (
		<li className="flex gap-3">
			<Icon
				aria-hidden="true"
				className={`size-8 shrink-0 ${fact.tone === "danger" ? "text-danger" : "text-success"}`}
			/>
			<div className="flex flex-col gap-0.5">
				<p className="font-bold">{fact.title}</p>
				<div className="text-xs text-muted">{fact.note}</div>
			</div>
		</li>
	);
}

function facts(
	product: ProductDetailView,
	dict: Dictionary,
	viewer: Viewer,
): Fact[] {
	const f = dict.product.facts;
	const platform = dict.platforms[product.platform];
	const refundable = product.type === "digital_key";
	return [
		product.compatible
			? { icon: CircleCheck, title: product.regionLabel, note: f.compatible }
			: {
					icon: Ban,
					title: product.regionLabel,
					note: <Incompatible product={product} dict={dict} viewer={viewer} />,
					tone: "danger",
				},
		{
			icon: Gamepad2,
			title: platform,
			note: f.activateOn.replace("{platform}", platform),
		},
		{
			icon: KeyRound,
			title: f.types[product.type],
			note: f.typeNotes[product.type],
		},
		{
			icon: RotateCcw,
			title: refundable ? f.refunds.instant : f.refunds.none,
			note: refundable ? f.refundNotes.instant : f.refundNotes.none,
		},
	];
}

function Incompatible({
	product,
	dict,
	viewer,
}: {
	product: ProductDetailView;
	dict: Dictionary;
	viewer: Viewer;
}) {
	const labels = dict.product.restrictions;
	const country = countryName(viewer.lang, viewer.country);
	return (
		<div className="flex flex-col gap-0.5">
			<p className="text-foreground">
				{`${labels.incompatible.replace("{country}", country)} ${labels.check} `}
				<RegionRestrictions
					regionLabel={product.regionLabel}
					countries={product.supportedCountries}
					viewerCountry={viewer.country}
					lang={viewer.lang}
					labels={labels}
				/>
			</p>
			{/* TODO(search): /all?text= 404s until search exists; check this link once it lands. */}
			<Link
				href={`/${viewer.lang}/all?text=${encodeURIComponent(product.name)}`}
				className="font-bold text-primary underline"
			>
				{labels.findOne}
			</Link>
		</div>
	);
}
