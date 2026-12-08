import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { resolveProvider } from "@/app/actions/pay";
import { HoldRefresher } from "@/components/checkout/HoldRefresher";
import { buttonClasses } from "@/components/ui/Button";
import { getDictionary, hasLocale } from "@/i18n/dictionaries";
import { formatEur } from "@/lib/catalog/format";
import { METHODS } from "@/lib/checkout/fees";
import { viewableOrder } from "@/lib/orders/backend";

// Stand-in for the Baltic bank links, which Stripe doesn't offer: test banks
// that approve or decline on a click.
export default async function ProviderPage({
	params,
	searchParams,
}: PageProps<"/[lang]/checkout/provider">) {
	const { lang } = await params;
	if (!hasLocale(lang)) notFound();
	await connection();
	const { order: id } = await searchParams;
	const order = typeof id === "string" ? await viewableOrder(id) : null;
	if (order?.status !== "incomplete") redirect(`/${lang}/checkout`);
	const p = (await getDictionary(lang)).checkout.provider;
	const method = METHODS.find((m) => m.id === order.method)?.label;

	return (
		<main className="flex flex-1 items-center justify-center bg-bg-1 page-x py-16">
			<HoldRefresher />
			<section className="flex w-full max-w-sm flex-col gap-4 rounded bg-surface p-6 text-center">
				<h1 className="text-xl font-bold">{p.title}</h1>
				<p className="text-sm text-muted">{method}</p>
				<p className="text-sm text-muted">{p.text}</p>
				<p className="flex flex-col">
					<span className="text-xs text-muted">{p.amount}</span>
					<span className="font-mono text-3xl font-bold tabular-nums">
						{formatEur(order.totalCents)}
					</span>
				</p>
				<form action={resolveProvider} className="grid grid-cols-2 gap-3">
					<input type="hidden" name="lang" value={lang} />
					<input type="hidden" name="order" value={order.id} />
					<button
						type="submit"
						name="decision"
						value="decline"
						className={buttonClasses("outline")}
					>
						{p.decline}
					</button>
					<button
						type="submit"
						name="decision"
						value="approve"
						className={buttonClasses()}
					>
						{p.approve}
					</button>
				</form>
			</section>
		</main>
	);
}
