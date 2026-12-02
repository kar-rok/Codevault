import type { Dictionary } from "@/i18n/dictionaries";
import { featuredOffer } from "@/lib/catalog/featured";
import type { ProductDetailView, ProductPageView } from "@/lib/catalog/types";
import { DetailList, DetailSection } from "./DetailSection";
import { FeaturedOffer } from "./FeaturedOffer";
import { NewsletterBox } from "./NewsletterBox";
import { OfferSection } from "./OfferSection";
import { ProductHero } from "./ProductHero";
import { TrustBadges } from "./TrustBadges";

type ProductContentProps = {
	page: ProductPageView;
	dict: Dictionary;
	lang: string;
};

// Reference-store layout: hero, offers and details on the left; featured offer and
// trust panels in a right column on desktop; stacked on smaller screens.
export function ProductContent({ page, dict, lang }: ProductContentProps) {
	const { product } = page;
	const labels = dict.product;
	return (
		<div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,27%)]">
			<div className="flex flex-col gap-6">
				<ProductHero
					product={product}
					dict={dict}
					viewer={{ lang, country: page.viewerCountry }}
				/>
				<Offers page={page} labels={labels} />
				{product.description && (
					<DetailSection title={labels.description}>
						<p className="text-sm leading-relaxed text-muted-2">
							{product.description}
						</p>
					</DetailSection>
				)}
				<DetailSection title={labels.details}>
					<DetailList rows={detailRows(product, labels)} />
				</DetailSection>
				{product.minSpecs && (
					<DetailSection title={labels.minSpecs}>
						<DetailList
							rows={Object.entries(labels.specs).map(([key, label]) => ({
								label,
								value:
									product.minSpecs?.[key as keyof typeof labels.specs] ?? null,
							}))}
						/>
					</DetailSection>
				)}
			</div>
			<aside className="flex flex-col gap-6">
				<p className="text-center text-sm">{labels.trustpilot}</p>
				<Featured page={page} dict={dict} />
				<TrustBadges labels={labels} />
				<NewsletterBox labels={labels.newsletter} />
			</aside>
		</div>
	);
}

function Featured({ page, dict }: Pick<ProductContentProps, "page" | "dict">) {
	const offer = featuredOffer(page);
	if (!offer) return null;
	return (
		<FeaturedOffer
			slug={page.product.slug}
			offer={offer}
			moreCount={page.recommended.length + page.others.length - 1}
			cheapest={page.product.final}
			dict={dict}
		/>
	);
}

function Offers({
	page,
	labels,
}: {
	page: ProductPageView;
	labels: Dictionary["product"];
}) {
	if (page.recommended.length === 0 && page.others.length === 0) {
		return <p className="rounded bg-card p-5 text-muted">{labels.noOffers}</p>;
	}
	return (
		<>
			<OfferSection
				slug={page.product.slug}
				title={labels.recommended}
				offers={page.recommended}
				labels={labels}
				featured
			/>
			<OfferSection
				slug={page.product.slug}
				title={labels.others}
				offers={page.others}
				labels={labels}
			/>
		</>
	);
}

function detailRows(product: ProductDetailView, labels: Dictionary["product"]) {
	const list = (items: string[]) => (items.length ? items.join(", ") : null);
	return [
		{ label: labels.languages, value: list(product.languages) },
		{ label: labels.releaseDate, value: product.releaseDate },
		{ label: labels.publisher, value: product.publisher },
		{ label: labels.developers, value: list(product.developers) },
	];
}
