"use client";

import {
	Elements,
	PaymentElement,
	useElements,
	useStripe,
} from "@stripe/react-stripe-js";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import { type ReactNode, type RefObject, useRef, useState } from "react";
import { type StartFailure, startStripePayment } from "@/app/actions/pay";
import { buttonClasses } from "@/components/ui/Button";
import { PendingLabel } from "@/components/ui/PendingLabel";

const loaded = new Map<string, Promise<Stripe | null>>();

// One Stripe.js instance per key for the page's lifetime.
export function stripeFor(publishableKey: string) {
	let stripe = loaded.get(publishableKey);
	if (!stripe) {
		stripe = loadStripe(publishableKey);
		loaded.set(publishableKey, stripe);
	}
	return stripe;
}

type ProviderProps = {
	publishableKey: string;
	/** What the order will cost; the server's PaymentIntent has the same total. */
	amountCents: number;
	children: ReactNode;
};

// Deferred-intent Elements: the Payment Element renders before any
// PaymentIntent exists; the intent is created only on submit.
export function StripeProvider({
	publishableKey,
	amountCents,
	children,
}: ProviderProps) {
	return (
		<Elements
			stripe={stripeFor(publishableKey)}
			options={{
				mode: "payment",
				amount: amountCents,
				currency: "eur",
				appearance: { theme: "night" },
			}}
		>
			{children}
		</Elements>
	);
}

/** Card, Apple Pay, Google Pay, PayPal, Revolut Pay: whatever the account enables. */
export function StripeFields() {
	return <PaymentElement />;
}

type Started = { clientSecret: string; orderId: string };

// Where a failed start sends the buyer; a full load issues a fresh nonce.
const START_TARGET: Record<StartFailure, (lang: string) => string> = {
	expired: (lang) => `/${lang}/checkout`,
	cart: (lang) => `/${lang}/checkout`,
	email: (lang) => `/${lang}/checkout/payment?error=failed`,
	stock: (lang) => `/${lang}/checkout/payment?error=stock`,
	discount: (lang) => `/${lang}/checkout/payment?error=discount`,
	failed: (lang) => `/${lang}/checkout/payment?error=failed`,
};

type PayButtonProps = {
	form: RefObject<HTMLFormElement | null>;
	lang: string;
	ready: boolean;
	label: string;
	pendingLabel: string;
	/** Shown when Stripe gives no message of its own. */
	errorText: string;
};

// Starts the payment on the server once, then confirms it in the browser. A
// decline shows Stripe's message and the retry reuses the same PaymentIntent.
export function StripePayButton({
	form,
	lang,
	ready,
	label,
	pendingLabel,
	errorText,
}: PayButtonProps) {
	const stripe = useStripe();
	const elements = useElements();
	const started = useRef<Started | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function startOnce(): Promise<Started | null> {
		if (started.current || !form.current) return started.current;
		const res = await startStripePayment(new FormData(form.current));
		if (!res.ok) {
			window.location.assign(START_TARGET[res.error](lang));
			return null;
		}
		started.current = { clientSecret: res.clientSecret, orderId: res.orderId };
		return started.current;
	}

	async function pay() {
		if (!stripe || !elements) return;
		setBusy(true);
		setError(null);
		const { error: invalid } = await elements.submit();
		const payment = invalid ? null : await startOnce();
		if (!payment) {
			setError(invalid ? (invalid.message ?? errorText) : null);
			setBusy(false);
			return;
		}
		// Resolves only on an immediate error; success leaves for return_url.
		const { error: declined } = await stripe.confirmPayment({
			elements,
			clientSecret: payment.clientSecret,
			confirmParams: {
				return_url: `${window.location.origin}/${lang}/checkout/complete/${payment.orderId}`,
			},
		});
		setError(declined.message ?? errorText);
		setBusy(false);
	}

	return (
		<>
			<button
				type="button"
				onClick={pay}
				disabled={!ready || busy || !stripe || !elements}
				aria-busy={busy}
				className={buttonClasses()}
			>
				<PendingLabel
					pending={busy}
					label={label}
					pendingLabel={pendingLabel}
				/>
			</button>
			{error && (
				<p aria-live="polite" className="text-sm text-danger">
					{error}
				</p>
			)}
		</>
	);
}
