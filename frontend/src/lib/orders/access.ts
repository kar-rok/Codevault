import "server-only";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/session";
import { canView, getOrder, LAST_ORDER_COOKIE, type Order } from "./store";

// The order if this visitor may see it: its owner, or the guest browser that paid.
export async function viewableOrder(id: string): Promise<Order | null> {
	const order = getOrder(id);
	if (!order) return null;
	const [user, jar] = await Promise.all([getSession(), cookies()]);
	return canView(
		order,
		user?.username ?? null,
		jar.get(LAST_ORDER_COOKIE)?.value,
	)
		? order
		: null;
}
