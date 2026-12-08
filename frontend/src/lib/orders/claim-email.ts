import "server-only";
import { ordersClient } from "@/lib/grpc/client";
import { orderByToken } from "./backend";
import { sendPurchaseEmails } from "./email";

// Whoever settles first (webhook, complete page, wallet, mock bank) sends the
// purchase emails; the backend's claim lets exactly one caller through, so a
// guest who never comes back still gets them and nobody gets two.
export async function sendPurchaseEmailsOnce(
	orderId: string,
	origin: string,
	lang: string,
): Promise<void> {
	const claim = await ordersClient().claimPurchaseEmail({ orderId });
	if (claim.already) return;
	const order = await orderByToken(claim.token);
	if (order) await sendPurchaseEmails(order, claim.token, origin, lang);
}
