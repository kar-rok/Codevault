import { formatEur } from "@/lib/catalog/format";
import { METHODS } from "@/lib/checkout/fees";
import type { OrderView } from "./backend";

// Mock purchase emails, printed like the magic link. TODO(email): real sending.
export function sendPurchaseEmails(
	order: OrderView,
	token: string,
	origin: string,
	lang: string,
): void {
	const method =
		METHODS.find((m) => m.id === order.method)?.label ?? order.method;
	console.info(
		`[email] to ${order.email}: purchase confirmation for order ${order.id}, total ${formatEur(order.totalCents)}, paid with ${method}`,
	);
	console.info(
		`[email] to ${order.email}: your order ${order.id} is ready, keys at ${origin}/${lang}/keys/${token}`,
	);
}
