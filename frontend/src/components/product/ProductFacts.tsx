import {
	CircleAlert,
	CircleCheck,
	Gamepad2,
	KeyRound,
	type LucideIcon,
	RotateCcw,
} from "lucide-react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { ProductDetailView } from "@/lib/catalog/types";

type Fact = {
	icon: LucideIcon;
	title: string;
	note: string;
	tone?: "danger";
};

// Codevault's 2x2 grid beside the cover. Refund copy is mock: keys refund,
// top-ups don't.
export function ProductFacts({
	product,
	dict,
}: {
	product: ProductDetailView;
	dict: Dictionary;
}) {
	const labels = dict.product;
	return (
		<div className="flex flex-col gap-4">
			<ul
				aria-label={labels.facts.label}
				className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2"
			>
				{facts(product, dict).map((fact) => (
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
				<p
					className={`text-xs ${fact.tone === "danger" ? "font-bold text-danger" : "text-muted"}`}
				>
					{fact.note}
				</p>
			</div>
		</li>
	);
}

function facts(product: ProductDetailView, dict: Dictionary): Fact[] {
	const f = dict.product.facts;
	const platform = dict.platforms[product.platform];
	const refundable = product.type === "digital_key";
	return [
		product.compatible
			? { icon: CircleCheck, title: product.regionLabel, note: f.compatible }
			: {
					icon: CircleAlert,
					title: product.regionLabel,
					note: dict.product.incompatible,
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
