import { MessageCircleQuestion } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { CompleteFlow } from "@/components/checkout/CompleteFlow";
import { getDictionary, hasLocale } from "@/i18n/dictionaries";
import { viewableOrder } from "@/lib/orders/access";

export default async function CompletePage({
	params,
}: PageProps<"/[lang]/checkout/complete/[orderId]">) {
	const { lang, orderId } = await params;
	if (!hasLocale(lang)) notFound();
	await connection();
	const order = await viewableOrder(orderId);
	if (order?.status !== "fulfilled") redirect(`/${lang}/checkout`);
	const c = (await getDictionary(lang)).checkout.complete;

	return (
		<main className="flex flex-1 flex-col items-center gap-8 bg-bg-1 page-x py-16 text-center">
			<p className="font-mono text-xs text-muted">
				{c.order.replace("{id}", order.id)}
			</p>
			<CompleteFlow lang={lang} labels={c} />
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
