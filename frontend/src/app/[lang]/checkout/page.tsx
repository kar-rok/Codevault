import { Info } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { removeDiscount } from "@/app/actions/discount";
import { CartLineRow } from "@/components/cart/CartLineRow";
import { Summary } from "@/components/cart/Summary";
import { DiscountForm } from "@/components/checkout/DiscountForm";
import { ProductCard } from "@/components/landing/ProductCard";
import { buttonClasses } from "@/components/ui/Button";
import { type Dictionary, getDictionary, hasLocale } from "@/i18n/dictionaries";
import { getSession } from "@/lib/auth/session";
import { currentCart } from "@/lib/cart/current";
import { viewerCountry } from "@/lib/catalog";
import { formatEur } from "@/lib/catalog/format";
import {
	appliedCents,
	type CartDiscount,
	cartDiscount,
} from "@/lib/checkout/discount";
import { discountMessage } from "@/lib/checkout/discount-message";
import { inspiredPicks } from "@/lib/orders/inspired";
import { productHref } from "@/lib/routes";

export default async function CheckoutPage({
	params,
}: PageProps<"/[lang]/checkout">) {
	const { lang } = await params;
	if (!hasLocale(lang)) notFound();
	// Live prices on every visit: carts never store prices.
	await connection();
	const [dict, cart] = await Promise.all([getDictionary(lang), currentCart()]);
	const c = dict.checkout;

	if (cart.lines.length === 0) {
		return (
			<main className="flex flex-1 flex-col items-center justify-center gap-3 bg-bg-1 page-x py-16 text-center">
				<Info aria-hidden="true" className="size-10 text-muted" />
				<h1 className="text-2xl font-bold">{c.emptyTitle}</h1>
				<p className="text-muted">{c.emptyText}</p>
				<Link
					href={`/${lang}`}
					className={buttonClasses("primary", "md", "mt-2")}
				>
					{c.backHome}
				</Link>
			</main>
		);
	}

	const [picks, discount] = await Promise.all([
		inspiredPicks([...new Set(cart.lines.map((l) => l.slug))], viewerCountry()),
		getSession().then((user) => cartDiscount(cart, user?.email)),
	]);

	return (
		<main className="flex-1 bg-bg-1 page-x py-8">
			<div className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
				<section className="rounded bg-surface p-5">
					<h1 className="text-xl font-bold">{c.myCart}</h1>
					<ul>
						{cart.lines.map((line) => (
							<CartLineRow
								key={`${line.slug}|${line.vendor}`}
								line={line}
								lang={lang}
								dict={dict}
							/>
						))}
					</ul>
				</section>
				<div className="flex flex-col gap-4">
					<Summary
						cart={cart}
						feeCents={null}
						labels={c}
						discountCents={appliedCents(discount)}
					>
						{cart.hasUnavailable ? (
							<>
								<button type="button" disabled className={buttonClasses()}>
									{c.proceed}
								</button>
								<p className="text-xs text-danger">{c.removeUnavailable}</p>
							</>
						) : (
							<Link
								href={`/${lang}/checkout/payment`}
								className={buttonClasses()}
							>
								{c.proceed}
							</Link>
						)}
					</Summary>
					<details open={discount !== null} className="rounded bg-surface p-5">
						<summary className="cursor-pointer font-bold">{c.discount}</summary>
						{discount ? (
							<AppliedDiscount discount={discount} labels={c} />
						) : (
							<DiscountForm labels={c} />
						)}
					</details>
				</div>
			</div>
			{picks.length > 0 && (
				<section className="mt-10 flex flex-col gap-4">
					<h2 className="text-xl font-extrabold">{c.picks}</h2>
					<ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
						{picks.map((p) => (
							<li key={p.slug}>
								<ProductCard
									product={p}
									labels={dict.card}
									platformLabel={dict.platforms[p.platform]}
									href={productHref(lang, p.slug)}
								/>
							</li>
						))}
					</ul>
				</section>
			)}
		</main>
	);
}

// The cookie's code: what it takes off now, or why it no longer applies.
function AppliedDiscount({
	discount: { code, quote },
	labels,
}: {
	discount: CartDiscount;
	labels: Dictionary["checkout"];
}) {
	return (
		<form action={removeDiscount} className="mt-3 flex flex-col gap-2">
			<div className="flex items-center justify-between gap-2 text-sm">
				<span className="font-bold">
					{quote?.reason === ""
						? labels.discountApplied
								.replace("{code}", code)
								.replace("{amount}", formatEur(quote.discountCents))
						: code}
				</span>
				<button
					type="submit"
					aria-label={labels.discountRemoveLabel}
					className={buttonClasses("outline")}
				>
					{labels.discountRemove}
				</button>
			</div>
			{quote?.reason !== "" && (
				<p role="status" className="text-xs text-danger">
					{discountMessage(
						labels,
						quote?.reason ?? "failed",
						quote?.minPurchaseCents ?? 0,
					)}
				</p>
			)}
		</form>
	);
}
