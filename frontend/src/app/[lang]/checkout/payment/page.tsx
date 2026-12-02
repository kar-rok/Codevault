import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { PaymentError } from "@/components/checkout/PaymentError";
import { PaymentForm } from "@/components/checkout/PaymentForm";
import { getDictionary, hasLocale } from "@/i18n/dictionaries";
import { currentCart } from "@/lib/cart/current";
import { issueNonce } from "@/lib/orders/nonce";

export default async function PaymentPage({
	params,
	searchParams,
}: PageProps<"/[lang]/checkout/payment">) {
	const { lang } = await params;
	if (!hasLocale(lang)) notFound();
	await connection();
	const [dict, cart, query] = await Promise.all([
		getDictionary(lang),
		currentCart(),
		searchParams,
	]);
	if (cart.count === 0 || cart.hasUnavailable) redirect(`/${lang}/checkout`);
	const p = dict.checkout.payment;
	const error =
		query.error === "card"
			? { title: p.errorCard, text: p.errorCardText }
			: query.error === "declined"
				? { title: p.errorDeclined, text: p.errorDeclinedText }
				: null;

	return (
		<main className="flex flex-1 flex-col gap-4 bg-bg-1 page-x py-8">
			{error && <PaymentError {...error} dismiss={p.dismiss} />}
			<PaymentForm cart={cart} lang={lang} dict={dict} nonce={issueNonce()} />
		</main>
	);
}
