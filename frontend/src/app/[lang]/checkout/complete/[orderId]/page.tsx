import { MessageCircleQuestion, Undo2 } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { CompleteFlow } from "@/components/checkout/CompleteFlow";
import { PaymentPending } from "@/components/checkout/PaymentPending";
import { KeyCard } from "@/components/keys/KeyCard";
import { buttonClasses } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { type Dictionary, getDictionary, hasLocale } from "@/i18n/dictionaries";
import { authEnv } from "@/lib/auth/auth-env";
import { HUMAN_COOKIE, isHuman } from "@/lib/checkout/human";
import { type OrderView, viewableOrder } from "@/lib/orders/backend";
import { settleStripe } from "@/lib/stripe/settle";

type Labels = Dictionary["checkout"]["complete"];

export default async function CompletePage({
	params,
	searchParams,
}: PageProps<"/[lang]/checkout/complete/[orderId]">) {
	const { lang, orderId } = await params;
	if (!hasLocale(lang)) notFound();
	await connection();
	const { redirect_status } = await searchParams;
	const state = await completeState(orderId, lang, redirect_status);
	const dict = await getDictionary(lang);
	const c = dict.checkout.complete;
	const human =
		typeof state === "object" &&
		isHuman((await cookies()).get(HUMAN_COOKIE)?.value, state.id);

	return (
		<main className="flex flex-1 flex-col items-center gap-8 bg-bg-1 page-x py-16 text-center">
			<p className="font-mono text-xs text-muted">
				{c.order.replace("{id}", orderId)}
			</p>
			<Panel as="div" className="flex w-full max-w-2xl flex-col items-center">
				{state === "pending" && <PaymentPending labels={c} />}
				{state === "refunded" && <Refunded lang={lang} labels={c} />}
				{typeof state === "object" && (
					<CompleteFlow
						lang={lang}
						labels={c}
						orderId={state.id}
						siteKey={authEnv(process.env).turnstileSiteKey}
						verified={human}
					>
						{/* Key data leaves the server only after the human check. */}
						{human &&
							state.keys.map((key) => (
								<KeyCard
									key={key.id}
									keyView={key}
									owner={{ orderId: state.id }}
									lang={lang}
									labels={dict.keys}
								/>
							))}
					</CompleteFlow>
				)}
			</Panel>
			<Panel as="aside" className="flex items-center gap-3 text-sm">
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
			</Panel>
		</main>
	);
}

// A fulfilled order this visitor may see, or where its Stripe payment stands. Doesn't wait for the webhook: an
// incomplete Stripe order is settled from here.
async function completeState(
	orderId: string,
	lang: string,
	redirectStatus: string | string[] | undefined,
): Promise<OrderView | "pending" | "refunded"> {
	const order = await viewableOrder(orderId);
	if (!order) redirect(`/${lang}/checkout`);
	if (order.status === "fulfilled") return order;
	const unsettled =
		order.status === "incomplete" || order.status === "paid_unfulfilled";
	if (!order.paymentIntentId || !unsettled) redirect(`/${lang}/checkout`);
	const cardError = `/${lang}/checkout/payment?error=card`;
	if (redirectStatus === "failed") redirect(cardError);
	const result = await settleStripe(order.paymentIntentId).catch((err) => {
		console.error(
			"complete page settle",
			orderId,
			err instanceof Error ? err.message : "unknown error",
		);
		return "pending" as const;
	});
	if (result === "failed") redirect(cardError);
	if (result !== "fulfilled") return result;
	const settled = await viewableOrder(orderId);
	return settled?.status === "fulfilled" ? settled : "pending";
}

function Refunded({ lang, labels }: { lang: string; labels: Labels }) {
	return (
		<div aria-live="polite" className="flex flex-col items-center gap-3">
			<Undo2 aria-hidden="true" className="size-12 text-primary" />
			<p className="text-xl font-bold">{labels.refunded}</p>
			<p className="text-muted">{labels.refundedText}</p>
			<Link
				href={`/${lang}/checkout`}
				className={buttonClasses("primary", "md", "mt-2")}
			>
				{labels.backToCart}
			</Link>
		</div>
	);
}
