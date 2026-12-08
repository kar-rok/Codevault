// Payment methods and service fees; ids and fees match backend
// internal/orders/fees.go and the CreateOrder proto allow-list.

export type MethodId =
	| "wallet"
	| "stripe"
	| "bank-swedbank"
	| "bank-seb"
	| "bank-luminor";

export type Method = {
	id: MethodId;
	/** stripe: the Payment Element; provider: the mock bank stand-in page. */
	kind: "wallet" | "stripe" | "provider";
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
		subtitle: "Pay from your balance",
		badge: "CV",
	},
	{
		id: "stripe",
		kind: "stripe",
		label: "Card & more (Stripe)",
		subtitle: "Card, Apple Pay, Google Pay, PayPal, Revolut Pay",
		badge: "CARD",
	},
	{
		id: "bank-swedbank",
		kind: "provider",
		label: "Swedbank (test bank)",
		subtitle: "Bank link",
		badge: "SWB",
	},
	{
		id: "bank-seb",
		kind: "provider",
		label: "SEB (test bank)",
		subtitle: "Bank link",
		badge: "SEB",
	},
	{
		id: "bank-luminor",
		kind: "provider",
		label: "Luminor (test bank)",
		subtitle: "Bank link",
		badge: "LUM",
	},
];

export const isMethodId = (v: unknown): v is MethodId =>
	METHODS.some((m) => m.id === v);

export const methodKind = (id: string): Method["kind"] | undefined =>
	METHODS.find((m) => m.id === id)?.kind;

const pct = (subtotal: number, percent: number) =>
	Math.round((subtotal * percent) / 100);

export function feeCents(method: MethodId, subtotal: number): number {
	switch (method) {
		case "stripe":
			return pct(subtotal, 4) + 30;
		case "bank-swedbank":
		case "bank-seb":
		case "bank-luminor":
			return 49;
		case "wallet":
			return 0;
	}
}
