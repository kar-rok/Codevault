"use client";

import { Lock } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { refreshHold } from "@/app/actions/hold";
import { payOrder, payWithWallet } from "@/app/actions/pay";
import { CartLineRow } from "@/components/cart/CartLineRow";
import { Summary } from "@/components/cart/Summary";
import {
	StripeFields,
	StripePayButton,
	StripeProvider,
} from "@/components/checkout/StripePayment";
import { buttonClasses } from "@/components/ui/Button";
import { PendingLabel } from "@/components/ui/PendingLabel";
import type { Dictionary } from "@/i18n/dictionaries";
import type { PricedCart } from "@/lib/cart/price";
import { formatEur } from "@/lib/catalog/format";
import {
	feeCents,
	METHODS,
	type Method,
	type MethodId,
} from "@/lib/checkout/fees";
import type { Shortfall } from "@/lib/orders/backend";

type Labels = Dictionary["checkout"]["payment"];

type PaymentFormProps = {
	cart: PricedCart;
	lang: string;
	dict: Dictionary;
	/** Guests type the email their keys go to; accounts use theirs. */
	guest: boolean;
	/** One-time token; the server refuses a second submit. */
	nonce: string;
	/** Stripe publishable key; null in dev without keys (mock card). */
	stripeKey: string | null;
	/** Signed-in wallet balance; null for guests or when unknown. */
	walletCents: number | null;
	/** What the applied discount code takes off now; 0 for none. */
	discountCents: number;
};

const CARD_FIELDS = [
	{
		name: "card",
		label: "cardNumber",
		autoComplete: "cc-number",
		inputMode: "numeric",
		placeholder: "1234 5678 9012 3456",
		maxLength: 19,
	},
	{
		name: "name",
		label: "cardName",
		autoComplete: "cc-name",
		inputMode: "text",
		placeholder: "Jane Doe",
		maxLength: 60,
	},
	{
		name: "exp",
		label: "cardExp",
		autoComplete: "cc-exp",
		inputMode: "numeric",
		placeholder: "MM / YY",
		maxLength: 7,
	},
	{
		name: "cvc",
		label: "cardCvc",
		autoComplete: "cc-csc",
		inputMode: "numeric",
		placeholder: "123",
		maxLength: 4,
	},
] as const;

type CardField = (typeof CARD_FIELDS)[number]["name"];
type Card = Record<CardField, string>;

// Display formatting only; the server strips non-digits before deciding.
function formatField(name: CardField, raw: string): string {
	if (name === "card")
		return raw
			.replace(/\D/g, "")
			.slice(0, 16)
			.replace(/(\d{4})(?=\d)/g, "$1 ");
	if (name === "exp") {
		const d = raw.replace(/\D/g, "").slice(0, 4);
		return d.length > 2 ? `${d.slice(0, 2)} / ${d.slice(2)}` : d;
	}
	if (name === "cvc") return raw.replace(/\D/g, "").slice(0, 4);
	return raw;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Holds the cart's keys on mount. null until the first answer; a failed
// hold leaves the check to the server on submit.
function useHold(): Shortfall[] | null {
	const [short, setShort] = useState<Shortfall[] | null>(null);
	useEffect(() => {
		let live = true;
		refreshHold().then((r) => {
			if (live) setShort(r.ok ? r.short : []);
		});
		return () => {
			live = false;
		};
	}, []);
	return short;
}

function stockNote(
	short: Shortfall[] | null,
	slug: string,
	vendor: string,
	p: Labels,
): string | undefined {
	const s = short?.find((x) => x.slug === slug && x.vendor === vendor);
	if (!s) return undefined;
	return s.available === 0
		? p.outOfStock
		: p.onlyLeft
				.replace("{n}", String(s.available))
				.replace("{vendor}", vendor);
}

function subtitleOf(
	m: Method,
	p: Labels,
	stripeKey: string | null,
	walletCents: number | null,
): string {
	if (m.kind === "wallet") {
		return walletCents === null
			? p.walletUnavailable
			: p.walletBalance.replace("{amount}", formatEur(walletCents));
	}
	if (m.kind === "stripe" && !stripeKey) return p.stripeMock;
	return m.subtitle;
}

// Method picker + order summary. The shown fee is a preview; the server
// re-prices and recomputes everything on submit. Stripe is paid through the
// Payment Element; the wallet and the mock methods submit the form.
export function PaymentForm({
	cart,
	lang,
	dict,
	guest,
	nonce,
	stripeKey,
	walletCents,
	discountCents,
}: PaymentFormProps) {
	const c = dict.checkout;
	const p = c.payment;
	const formRef = useRef<HTMLFormElement>(null);
	const [method, setMethod] = useState<MethodId | null>(null);
	const [card, setCard] = useState<Card>({
		card: "",
		name: "",
		exp: "",
		cvc: "",
	});
	const [email, setEmail] = useState("");
	const short = useHold();
	const methods = METHODS.filter((m) => m.kind !== "wallet" || !guest);
	// Fees are charged on the discounted subtotal, as the backend does.
	const net = cart.subtotalCents - discountCents;
	const walletShort =
		walletCents === null || walletCents < net + feeCents("wallet", net);
	const stripeElement = method === "stripe" && stripeKey !== null;
	const mockCard = method === "stripe" && stripeKey === null;
	const ready =
		method !== null &&
		!cart.hasUnavailable &&
		short !== null &&
		short.length === 0 &&
		(!guest || EMAIL.test(email.trim())) &&
		(!mockCard || Object.values(card).every((v) => v.trim() !== ""));
	const vendor =
		cart.vendors.length === 1 ? cart.vendors[0] : p.multipleVendors;

	const body = (
		<form
			ref={formRef}
			action={method === "wallet" ? payWithWallet : payOrder}
			className="grid items-start gap-6 lg:grid-cols-[1fr_24rem]"
		>
			<input type="hidden" name="lang" value={lang} />
			<input type="hidden" name="nonce" value={nonce} />
			<fieldset className="panel flex flex-col gap-2">
				<legend className="float-left mb-3 text-xl font-bold">{p.title}</legend>
				{methods.map((m) => (
					<MethodOption
						key={m.id}
						method={m}
						subtitle={subtitleOf(m, p, stripeKey, walletCents)}
						disabled={m.kind === "wallet" && walletShort}
						selected={method === m.id}
						onSelect={() => setMethod(m.id)}
					>
						{m.kind === "stripe" && stripeElement && (
							<StripeDetails hint={p.stripeTestHint} />
						)}
						{m.kind === "stripe" && mockCard && (
							<MockCardFields card={card} setCard={setCard} p={p} />
						)}
					</MethodOption>
				))}
			</fieldset>
			<div className="flex flex-col gap-4">
				<section className="panel">
					<h2 className="text-lg font-bold">{p.orderSummary}</h2>
					<ul>
						{cart.lines.map((line) => (
							<CartLineRow
								key={`${line.slug}|${line.vendor}`}
								line={line}
								lang={lang}
								dict={dict}
								compact
								notice={stockNote(short, line.slug, line.vendor, p)}
							/>
						))}
					</ul>
				</section>
				{guest && (
					<label className="panel flex flex-col gap-1.5 text-xs font-bold text-muted-2">
						{p.email}
						<input
							type="email"
							name="email"
							required
							autoComplete="email"
							maxLength={254}
							value={email}
							onChange={(e) => setEmail(e.target.value)}
							className="h-11 rounded-control border border-white/20 bg-card px-3 text-base font-normal text-foreground focus:border-primary focus:outline-none"
						/>
					</label>
				)}
				<Summary
					cart={cart}
					feeCents={method ? feeCents(method, net) : null}
					labels={c}
					discountCents={discountCents}
				>
					<p className="text-xs text-muted">
						{p.onBehalf.replace("{vendor}", vendor)}
					</p>
					{stripeElement ? (
						<StripePayButton
							form={formRef}
							lang={lang}
							ready={ready}
							label={p.continue}
							pendingLabel={p.processing}
							errorText={p.stripeError}
						/>
					) : (
						<SubmitButton
							ready={ready}
							label={p.continue}
							pendingLabel={p.processing}
						/>
					)}
					<p className="text-xs text-muted">{p.terms}</p>
				</Summary>
			</div>
		</form>
	);

	if (!stripeKey) return body;
	return (
		<StripeProvider
			publishableKey={stripeKey}
			amountCents={net + feeCents("stripe", net)}
		>
			{body}
		</StripeProvider>
	);
}

function MethodOption({
	method,
	subtitle,
	disabled,
	selected,
	onSelect,
	children,
}: {
	method: Method;
	subtitle: string;
	disabled: boolean;
	selected: boolean;
	onSelect: () => void;
	/** Details shown under the method once it is picked. */
	children?: ReactNode;
}) {
	return (
		<div
			className={`overflow-hidden rounded border-2 bg-bg-2 shadow-md shadow-shadow transition-colors ${selected ? "border-primary" : "border-transparent"}`}
		>
			<label
				className={`flex items-center gap-4 p-4 ${disabled ? "opacity-50" : "cursor-pointer hover:bg-surface-2"}`}
			>
				<input
					type="radio"
					name="method"
					value={method.id}
					disabled={disabled}
					checked={selected}
					onChange={onSelect}
					className="size-4 accent-primary"
				/>
				<span
					aria-hidden="true"
					className="flex h-9 w-14 shrink-0 items-center justify-center rounded bg-pay-bar text-xs font-extrabold text-card"
				>
					{method.badge}
				</span>
				<span className="flex flex-col">
					<span className="font-bold">{method.label}</span>
					<span className="text-xs text-muted">{subtitle}</span>
				</span>
			</label>
			{selected && children}
		</div>
	);
}

function StripeDetails({ hint }: { hint: string }) {
	return (
		<div className="flex flex-col gap-3 border-t border-white/10 p-4">
			<StripeFields />
			<p className="text-xs text-muted">{hint}</p>
		</div>
	);
}

function MockCardFields({
	card,
	setCard,
	p,
}: {
	card: Card;
	setCard: (update: (card: Card) => Card) => void;
	p: Labels;
}) {
	return (
		<div className="grid gap-4 border-t border-white/10 p-4 sm:grid-cols-2">
			{CARD_FIELDS.map((f) => (
				<label
					key={f.name}
					className={`flex flex-col gap-1.5 text-xs font-bold text-muted-2 ${f.name === "card" || f.name === "name" ? "sm:col-span-2" : ""}`}
				>
					{p[f.label]}
					<input
						name={f.name}
						autoComplete={f.autoComplete}
						inputMode={f.inputMode}
						placeholder={f.placeholder}
						maxLength={f.maxLength}
						value={card[f.name]}
						onChange={(e) =>
							setCard((v) => ({
								...v,
								[f.name]: formatField(f.name, e.target.value),
							}))
						}
						className="h-11 rounded-control border border-white/20 bg-card px-3 text-base font-normal text-foreground placeholder:text-muted/60 focus:border-primary focus:outline-none"
					/>
				</label>
			))}
			<p className="flex items-center gap-1.5 text-xs font-bold text-success sm:col-span-2">
				<Lock aria-hidden="true" className="size-3.5" />
				{p.secure}
			</p>
			<p className="text-xs text-muted sm:col-span-2">{p.testHint}</p>
		</div>
	);
}

function SubmitButton({
	ready,
	label,
	pendingLabel,
}: {
	ready: boolean;
	label: string;
	pendingLabel: string;
}) {
	const { pending } = useFormStatus();
	return (
		<button
			type="submit"
			disabled={!ready || pending}
			aria-busy={pending}
			className={buttonClasses()}
		>
			<PendingLabel
				pending={pending}
				label={label}
				pendingLabel={pendingLabel}
			/>
		</button>
	);
}
