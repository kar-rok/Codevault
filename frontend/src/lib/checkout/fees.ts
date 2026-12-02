// Mock payment methods and service fees. TODO(stripe): real methods and fees.

export type MethodId =
	| "wallet"
	| "card"
	| "paypal"
	| "bank-swedbank"
	| "bank-seb"
	| "bank-luminor"
	| "apple"
	| "google"
	| "crypto";

export type Method = {
	id: MethodId;
	kind: "wallet" | "card" | "provider";
	label: string;
	subtitle: string;
	/** Text badge shown in place of a brand logo. */
	badge: string;
};

export const METHODS: Method[] = [
	{
		id: "wallet",
		kind: "wallet",
		label: "Codevault Wallet",
		subtitle: "Balance: €0.00",
		badge: "CV",
	},
	{
		id: "card",
		kind: "card",
		label: "Credit or debit card",
		subtitle: "Visa, Mastercard, Maestro",
		badge: "CARD",
	},
	{
		id: "paypal",
		kind: "provider",
		label: "PayPal",
		subtitle: "Pay with your PayPal account",
		badge: "PP",
	},
	{
		id: "bank-swedbank",
		kind: "provider",
		label: "Swedbank",
		subtitle: "Bank link",
		badge: "SWB",
	},
	{
		id: "bank-seb",
		kind: "provider",
		label: "SEB",
		subtitle: "Bank link",
		badge: "SEB",
	},
	{
		id: "bank-luminor",
		kind: "provider",
		label: "Luminor",
		subtitle: "Bank link",
		badge: "LUM",
	},
	{
		id: "apple",
		kind: "provider",
		label: "Apple Pay",
		subtitle: "Pay with Apple Pay",
		badge: "AP",
	},
	{
		id: "google",
		kind: "provider",
		label: "Google Pay",
		subtitle: "Pay with Google Pay",
		badge: "GP",
	},
	{
		id: "crypto",
		kind: "provider",
		label: "Crypto",
		subtitle: "BTC, ETH, USDT",
		badge: "₿",
	},
];

export const isMethodId = (v: unknown): v is MethodId =>
	METHODS.some((m) => m.id === v);

const pct = (subtotal: number, percent: number) =>
	Math.round((subtotal * percent) / 100);

export function feeCents(method: MethodId, subtotal: number): number {
	switch (method) {
		case "card":
		case "apple":
		case "google":
			return pct(subtotal, 4) + 30;
		case "paypal":
			return pct(subtotal, 5) + 35;
		case "bank-swedbank":
		case "bank-seb":
		case "bank-luminor":
			return 49;
		case "crypto":
			return pct(subtotal, 1);
		case "wallet":
			return 0;
	}
}
