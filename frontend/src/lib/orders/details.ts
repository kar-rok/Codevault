import { METHODS } from "@/lib/checkout/fees";
import type { OrderView } from "./backend";

export type PaymentHeadline = "paid" | "incomplete" | "failed" | "refunded";

export type DeliveryStatus =
	| "delivered"
	| "returned"
	| "incomplete"
	| "not_delivered";

/** One line of an order's products: a key, or an item of an order without keys. */
export type ProductRow = {
	key: string;
	name: string;
	vendor: string;
	unitCents: number;
	qty: number;
	imageKey: string | null;
	status: DeliveryStatus;
	/** What returning the key gave back, cents; 0 unless returned. */
	refundCents: number;
	/** Returned to the card, Stripe refund not recorded yet. */
	refundOwed: boolean;
};

const HEADLINES: Record<OrderView["status"], PaymentHeadline> = {
	fulfilled: "paid",
	incomplete: "incomplete",
	declined: "failed",
	// Paid through Stripe but the keys were gone, so it was refunded.
	paid_unfulfilled: "refunded",
};

export const paymentHeadline = (o: OrderView): PaymentHeadline =>
	HEADLINES[o.status];

export function productRows(o: OrderView): ProductRow[] {
	if (o.keys.length > 0) {
		return o.keys.map((k) => {
			const returned = k.state === "refunded";
			return {
				key: k.id,
				name: k.productName,
				vendor: k.vendor,
				unitCents: k.unitCents,
				qty: 1,
				imageKey: k.imageKey,
				status: returned ? "returned" : "delivered",
				refundCents: returned ? k.refundCents : 0,
				refundOwed: returned && k.refundOwed,
			};
		});
	}
	const status = o.status === "incomplete" ? "incomplete" : "not_delivered";
	return o.items.map((it, i) => ({
		key: `${i}-${it.slug}-${it.vendor}`,
		name: it.name,
		vendor: it.vendor,
		unitCents: it.unitCents,
		qty: it.qty,
		imageKey: it.imageKey,
		status,
		refundCents: 0,
		refundOwed: false,
	}));
}

export const methodLabel = (method: string): string =>
	METHODS.find((m) => m.id === method)?.label ?? method;

// UTC, like the rest of the account pages: server and browser render the same text.
export function formatDateTime(iso: string, lang: string): string {
	return new Intl.DateTimeFormat(lang, {
		dateStyle: "medium",
		timeStyle: "short",
		timeZone: "UTC",
	})
		.format(new Date(iso))
		.concat(" UTC");
}
