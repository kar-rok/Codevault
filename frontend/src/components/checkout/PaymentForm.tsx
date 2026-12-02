"use client";

import { Lock } from "lucide-react";
import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { refreshHold } from "@/app/actions/hold";
import { payOrder } from "@/app/actions/pay";
import { CartLineRow } from "@/components/cart/CartLineRow";
import { Summary } from "@/components/cart/Summary";
import { buttonClasses } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";
import type { PricedCart } from "@/lib/cart/price";
import { feeCents, METHODS, type MethodId } from "@/lib/checkout/fees";
import type { Shortfall } from "@/lib/orders/backend";

type PaymentFormProps = {
	cart: PricedCart;
	lang: string;
	dict: Dictionary;
	/** Guests type the email their keys go to; accounts use theirs. */
	guest: boolean;
	/** One-time token; the server refuses a second submit. */
	nonce: string;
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
	p: Dictionary["checkout"]["payment"],
): string | undefined {
	const s = short?.find((x) => x.slug === slug && x.vendor === vendor);
	if (!s) return undefined;
	return s.available === 0
		? p.outOfStock
		: p.onlyLeft
				.replace("{n}", String(s.available))
				.replace("{vendor}", vendor);
}

// Method picker + order summary. The shown fee is a preview; the server
// re-prices and recomputes everything on submit.
export function PaymentForm({
	cart,
	lang,
	dict,
	guest,
	nonce,
}: PaymentFormProps) {
	const c = dict.checkout;
	const p = c.payment;
	const [method, setMethod] = useState<MethodId | null>(null);
	const [card, setCard] = useState<Record<CardField, string>>({
		card: "",
		name: "",
		exp: "",
		cvc: "",
	});
	const [email, setEmail] = useState("");
	const short = useHold();
	const isCard = method === "card";
	const ready =
		method !== null &&
		!cart.hasUnavailable &&
		short !== null &&
		short.length === 0 &&
		(!guest || EMAIL.test(email.trim())) &&
		(!isCard || Object.values(card).every((v) => v.trim() !== ""));
	const vendor =
		cart.vendors.length === 1 ? cart.vendors[0] : p.multipleVendors;

	return (
		<form
			action={payOrder}
			className="grid items-start gap-6 lg:grid-cols-[1fr_24rem]"
		>
			<input type="hidden" name="lang" value={lang} />
			<input type="hidden" name="nonce" value={nonce} />
			<fieldset className="flex flex-col gap-2 rounded bg-surface p-5">
				<legend className="float-left mb-3 text-xl font-bold">{p.title}</legend>
				{METHODS.map((m) => {
					const disabled = m.kind === "wallet";
					const selected = method === m.id;
					return (
						<div
							key={m.id}
							className={`overflow-hidden rounded border-2 bg-bg-2 shadow-md shadow-shadow transition-colors ${selected ? "border-primary" : "border-transparent"}`}
						>
							<label
								className={`flex items-center gap-4 p-4 ${disabled ? "opacity-50" : "cursor-pointer hover:bg-surface-2"}`}
							>
								<input
									type="radio"
									name="method"
									value={m.id}
									disabled={disabled}
									checked={method === m.id}
									onChange={() => setMethod(m.id)}
									className="size-4 accent-primary"
								/>
								<span
									aria-hidden="true"
									className="flex h-9 w-14 shrink-0 items-center justify-center rounded bg-pay-bar text-xs font-extrabold text-card"
								>
									{m.badge}
								</span>
								<span className="flex flex-col">
									<span className="font-bold">{m.label}</span>
									<span className="text-xs text-muted">{m.subtitle}</span>
								</span>
							</label>
							{m.kind === "card" && isCard && (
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
									<p className="text-xs text-muted sm:col-span-2">
										{p.testHint}
									</p>
								</div>
							)}
						</div>
					);
				})}
			</fieldset>
			<div className="flex flex-col gap-4">
				<section className="rounded bg-surface p-5">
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
					<label className="flex flex-col gap-1.5 rounded bg-surface p-5 text-xs font-bold text-muted-2">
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
					feeCents={method ? feeCents(method, cart.subtotalCents) : null}
					labels={c}
				>
					<p className="text-xs text-muted">
						{p.onBehalf.replace("{vendor}", vendor)}
					</p>
					<SubmitButton ready={ready} label={p.continue} />
					<p className="text-xs text-muted">{p.terms}</p>
				</Summary>
			</div>
		</form>
	);
}

function SubmitButton({ ready, label }: { ready: boolean; label: string }) {
	const { pending } = useFormStatus();
	return (
		<button
			type="submit"
			disabled={!ready || pending}
			className={buttonClasses()}
		>
			{label}
		</button>
	);
}
