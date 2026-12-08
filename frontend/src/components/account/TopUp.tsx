"use client";

import {
	Elements,
	PaymentElement,
	useElements,
	useStripe,
} from "@stripe/react-stripe-js";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { confirmTopUp, startTopUp } from "@/app/actions/top-up";
import { stripeFor } from "@/components/checkout/StripePayment";
import { buttonClasses } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatEur } from "@/lib/catalog/format";
import { TOP_UP_CENTS } from "@/lib/checkout/top-up";

type Labels = Dictionary["account"]["topUpPanel"];

type TopUpProps = {
	lang: string;
	labels: Labels;
};

type Started = { clientSecret: string; publishableKey: string; cents: number };

// Adds funds to the wallet through Stripe. Stripe redirects back to the
// balance page with ?payment_intent=…&redirect_status=…, which this reads to
// credit the top-up and show the new balance.
export function TopUp({ lang, labels }: TopUpProps) {
	const query = useSearchParams();
	const returnedIntent = query.get("payment_intent");
	const [cents, setCents] = useState<number | null>(null);
	const [started, setStarted] = useState<Started | null>(null);
	const [message, setMessage] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	async function start(form: FormData) {
		setBusy(true);
		setMessage(null);
		const res = await startTopUp(form);
		setBusy(false);
		if (res.ok) {
			setStarted({ ...res, cents: Number(form.get("cents")) });
		} else {
			setMessage(
				res.error === "unavailable" ? labels.unavailable : labels.error,
			);
		}
	}

	return (
		<section className="mt-6 flex flex-col gap-4 rounded-control bg-card p-5">
			<h2 className="text-lg font-bold">{labels.title}</h2>
			{returnedIntent && (
				<TopUpReturn
					paymentIntent={returnedIntent}
					redirectStatus={query.get("redirect_status")}
					labels={labels}
				/>
			)}
			{started ? (
				<Elements
					stripe={stripeFor(started.publishableKey)}
					options={{
						clientSecret: started.clientSecret,
						appearance: { theme: "night" },
					}}
				>
					<TopUpPayment
						lang={lang}
						label={labels.pay.replace("{amount}", formatEur(started.cents))}
						hint={labels.testHint}
						errorText={labels.error}
					/>
				</Elements>
			) : (
				<form action={start} className="flex flex-col gap-4">
					<input type="hidden" name="lang" value={lang} />
					<fieldset className="flex flex-wrap gap-2">
						<legend className="mb-2 text-xs font-bold text-muted-2">
							{labels.amount}
						</legend>
						{TOP_UP_CENTS.map((c) => (
							<label
								key={c}
								className={`cursor-pointer rounded-control border-2 px-4 py-2 font-bold ${cents === c ? "border-primary" : "border-white/20"}`}
							>
								<input
									type="radio"
									name="cents"
									value={c}
									checked={cents === c}
									onChange={() => setCents(c)}
									className="sr-only"
								/>
								{formatEur(c)}
							</label>
						))}
					</fieldset>
					<button
						type="submit"
						disabled={cents === null || busy}
						className={buttonClasses("primary", "md", "self-start")}
					>
						{labels.continue}
					</button>
				</form>
			)}
			{message && (
				<p aria-live="polite" className="text-sm text-danger">
					{message}
				</p>
			)}
		</section>
	);
}

function TopUpPayment({
	lang,
	label,
	hint,
	errorText,
}: {
	lang: string;
	label: string;
	hint: string;
	errorText: string;
}) {
	const stripe = useStripe();
	const elements = useElements();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function pay() {
		if (!stripe || !elements) return;
		setBusy(true);
		setError(null);
		// Resolves only on an immediate error; success leaves for return_url.
		const { error: declined } = await stripe.confirmPayment({
			elements,
			confirmParams: {
				return_url: `${window.location.origin}/${lang}/account/balance`,
			},
		});
		setError(declined.message ?? errorText);
		setBusy(false);
	}

	return (
		<div className="flex flex-col gap-3">
			<PaymentElement />
			<p className="text-xs text-muted">{hint}</p>
			<button
				type="button"
				onClick={pay}
				disabled={busy || !stripe || !elements}
				className={buttonClasses("primary", "md", "self-start")}
			>
				{label}
			</button>
			{error && (
				<p aria-live="polite" className="text-sm text-danger">
					{error}
				</p>
			)}
		</div>
	);
}

type ReturnState =
	| { status: "checking" }
	| { status: "credited"; balanceCents: number | null }
	| { status: "pending" | "failed" };

function TopUpReturn({
	paymentIntent,
	redirectStatus,
	labels,
}: {
	paymentIntent: string;
	redirectStatus: string | null;
	labels: Labels;
}) {
	const [state, setState] = useState<ReturnState>(
		redirectStatus === "failed" ? { status: "failed" } : { status: "checking" },
	);

	useEffect(() => {
		if (redirectStatus === "failed") return;
		let live = true;
		confirmTopUp(paymentIntent).then((res) => {
			if (!live) return;
			// A refund (the account is gone) can't reach a signed-in page; read as failed.
			if (res.status === "credited") {
				setState({ status: "credited", balanceCents: res.balanceCents });
			} else {
				setState({ status: res.status === "pending" ? "pending" : "failed" });
			}
		});
		return () => {
			live = false;
		};
	}, [paymentIntent, redirectStatus]);

	if (state.status === "checking") return null;
	return (
		<div aria-live="polite" className="rounded-control bg-surface p-4">
			{state.status === "credited" && (
				<>
					<p className="font-bold text-success">{labels.credited}</p>
					{state.balanceCents !== null && (
						<p>
							{labels.newBalance.replace(
								"{amount}",
								formatEur(state.balanceCents),
							)}
						</p>
					)}
				</>
			)}
			{state.status === "pending" && (
				<>
					<p className="font-bold">{labels.processing}</p>
					<p className="text-sm text-muted">{labels.processingText}</p>
				</>
			)}
			{state.status === "failed" && (
				<p className="font-bold text-danger">{labels.failed}</p>
			)}
		</div>
	);
}
