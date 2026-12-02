import { MessageCircleQuestion } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { CompleteFlow } from "@/components/checkout/CompleteFlow";
import { KeyCard } from "@/components/keys/KeyCard";
import { getDictionary, hasLocale } from "@/i18n/dictionaries";
import { mockOrderView } from "@/lib/account/mock";
import { getSession } from "@/lib/auth/session";
import { viewableOrder } from "@/lib/orders/backend";

export default async function CompletePage({
	params,
}: PageProps<"/[lang]/checkout/complete/[orderId]">) {
	const { lang, orderId } = await params;
	if (!hasLocale(lang)) notFound();
	await connection();
	const order = await completedOrder(orderId);
	if (!order) redirect(`/${lang}/checkout`);
	const dict = await getDictionary(lang);
	const c = dict.checkout.complete;

	return (
		<main className="flex flex-1 flex-col items-center gap-8 bg-bg-1 page-x py-16 text-center">
			<p className="font-mono text-xs text-muted">
				{c.order.replace("{id}", order.id)}
			</p>
			<CompleteFlow lang={lang} labels={c}>
				{order.keys.map((key) => (
					<KeyCard
						key={key.id}
						keyView={key}
						owner={{ orderId: order.id }}
						lang={lang}
						labels={dict.keys}
					/>
				))}
			</CompleteFlow>
			<aside className="flex items-center gap-3 rounded bg-surface p-4 text-sm">
				<MessageCircleQuestion
					aria-hidden="true"
					className="size-5 text-primary"
				/>
				<span>{c.issues}</span>
				<Link
					href={`/${lang}/account/tickets`}
					className="font-bold text-primary hover:underline"
				>
					{c.ticket}
				</Link>
			</aside>
		</main>
	);
}

// A fulfilled order this visitor may see, or a signed-in user's mock past order.
async function completedOrder(orderId: string) {
	const order = await viewableOrder(orderId);
	if (order) return order.status === "fulfilled" ? order : null;
	return (await getSession()) ? mockOrderView(orderId) : null;
}
