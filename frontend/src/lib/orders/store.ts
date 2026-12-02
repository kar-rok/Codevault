import { randomBytes } from "node:crypto";
import type { MethodId } from "@/lib/checkout/fees";

// Mock orders in memory. TODO(checkout): Postgres orders table (needs schema sign-off).

export type OrderStatus = "fulfilled" | "incomplete";

export type Order = {
	id: string;
	/** Username, or null for guests. */
	owner: string | null;
	/** Prices at purchase time. */
	lines: {
		slug: string;
		seller: string;
		name: string;
		qty: number;
		unitCents: number;
	}[];
	subtotalCents: number;
	feeCents: number;
	totalCents: number;
	method: MethodId;
	status: OrderStatus;
	createdAt: string;
};

export const LAST_ORDER_COOKIE = "cv_last_order";

const g = globalThis as { __cvOrders?: Map<string, Order> };
const store = () => {
	g.__cvOrders ??= new Map();
	return g.__cvOrders;
};

function newId(): string {
	const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";
	let id: string;
	do {
		id = `o-${[...randomBytes(6)].map((b) => alphabet[b % 36]).join("")}`;
	} while (store().has(id));
	return id;
}

export function createOrder(input: Omit<Order, "id" | "createdAt">): Order {
	const order = { ...input, id: newId(), createdAt: new Date().toISOString() };
	store().set(order.id, order);
	return order;
}

export const getOrder = (id: string): Order | undefined => store().get(id);

export function setStatus(id: string, status: OrderStatus) {
	const order = store().get(id);
	if (order) store().set(id, { ...order, status });
}

export const allOrders = (): Order[] => [...store().values()];

export const listOrders = (owner: string): Order[] =>
	allOrders()
		.filter((o) => o.owner === owner)
		.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

// Owners see their orders; guests only the order their browser just paid.
export function canView(
	order: Order,
	user: string | null,
	lastOrderId?: string,
): boolean {
	if (order.owner !== null) return order.owner === user;
	return lastOrderId !== undefined && lastOrderId === order.id;
}
