import "server-only";
import { timestampDate } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError } from "@connectrpc/connect";
import { cookies } from "next/headers";
import type { Key, Order } from "@/gen/codevault/orders/v1/orders_service_pb";
import { getSession } from "@/lib/auth/session";
import { type CartLine, getCart } from "@/lib/cart";
import type { MethodId } from "@/lib/checkout/fees";
import { ordersClient } from "@/lib/grpc/client";

/** Public id of the browser's hold on its cart's keys. */
export const HOLD_COOKIE = "cv_hold";
/** Public id of the browser's last order: the guest's proof of ownership. */
export const LAST_ORDER_COOKIE = "cv_last_order";
/** Access token of the last order, kept until the provider settles it. */
export const LAST_TOKEN_COOKIE = "cv_last_token";

export type Shortfall = { slug: string; vendor: string; available: number };

export type KeyView = {
	id: string;
	productName: string;
	vendor: string;
	unitCents: number;
	state: "unrevealed" | "revealed" | "refunded";
	/** Only set while state is "revealed". */
	code: string;
};

export type KeyOwner = { account: string; orderId: string; token: string };

export type OrderView = {
	id: string;
	status: "incomplete" | "fulfilled" | "declined";
	method: string;
	email: string;
	subtotalCents: number;
	feeCents: number;
	totalCents: number;
	/** ISO time. */
	createdAt: string;
	items: {
		slug: string;
		name: string;
		vendor: string;
		qty: number;
		unitCents: number;
	}[];
	keys: KeyView[];
};

const ORDER_ID = /^o-[0-9a-z]{12}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const toLines = (lines: CartLine[]) =>
	lines.map(({ slug, vendor, qty }) => ({ slug, vendor, qty }));
const toShort = (s: Shortfall[]): Shortfall[] =>
	s.map(({ slug, vendor, available }) => ({ slug, vendor, available }));

function toKeyView(k: Key): KeyView {
	const state = k.state as KeyView["state"];
	return {
		id: k.id,
		productName: k.productName,
		vendor: k.vendor,
		unitCents: k.unitCents,
		state,
		code: state === "revealed" ? k.code : "",
	};
}

function toView(o: Order): OrderView {
	return {
		id: o.id,
		status: o.status as OrderView["status"],
		method: o.method,
		email: o.email,
		subtotalCents: o.subtotalCents,
		feeCents: o.feeCents,
		totalCents: o.totalCents,
		createdAt: o.createdAt ? timestampDate(o.createdAt).toISOString() : "",
		items: o.items.map((i) => ({
			slug: i.productSlug,
			name: i.productName,
			vendor: i.vendor,
			qty: i.qty,
			unitCents: i.unitCents,
		})),
		keys: o.keys.map(toKeyView),
	};
}

// Not found, or not this caller's: both read as "no such order".
async function orNull<T>(load: () => Promise<T>): Promise<T | null> {
	try {
		return await load();
	} catch (err) {
		const code = ConnectError.from(err).code;
		if (code === Code.NotFound || code === Code.InvalidArgument) return null;
		throw err;
	}
}

const holdIdCookie = async () =>
	(await cookies()).get(HOLD_COOKIE)?.value ?? "";

// Reserves exactly these lines, refreshing the browser's hold when it has one.
// Callers store the returned holdId: cookies can't be set from here during render.
export async function holdCart(
	lines: CartLine[],
): Promise<{ holdId: string; short: Shortfall[] }> {
	// An unknown or expired hold id gets a fresh hold from the backend.
	const res = await ordersClient().holdCart({
		holdId: await holdIdCookie(),
		lines: toLines(lines),
	});
	return { holdId: res.holdId, short: toShort(res.shortfalls) };
}

// Creates an incomplete order for the visitor's cart from their hold.
export async function createOrder(input: {
	method: MethodId;
	email: string;
}): Promise<{ orderId: string; token: string } | { short: Shortfall[] }> {
	const [lines, user, holdId] = await Promise.all([
		getCart(),
		getSession(),
		holdIdCookie(),
	]);
	const res = await ordersClient().createOrder({
		holdId,
		lines: toLines(lines),
		method: input.method,
		email: input.email,
		account: user?.username ?? "",
	});
	if (res.shortfalls.length > 0) return { short: toShort(res.shortfalls) };
	return { orderId: res.orderId, token: res.accessToken };
}

export async function settleOrder(
	orderId: string,
	approve: boolean,
	keepHold: boolean,
): Promise<void> {
	await ordersClient().settleOrder({ orderId, approve, keepHold });
}

// The order if this visitor may see it: its account, or the guest browser that paid.
export async function viewableOrder(id: string): Promise<OrderView | null> {
	if (!ORDER_ID.test(id)) return null;
	const [user, jar] = await Promise.all([getSession(), cookies()]);
	const last = jar.get(LAST_ORDER_COOKIE)?.value ?? "";
	const owner = {
		account: user?.username ?? "",
		orderId: ORDER_ID.test(last) ? last : "",
		token: "",
	};
	const res = await orNull(() =>
		ordersClient().getOrder({ orderId: id, owner }),
	);
	return res?.order ? toView(res.order) : null;
}

export async function orderByToken(token: string): Promise<OrderView | null> {
	if (!TOKEN.test(token)) return null;
	const res = await orNull(() => ordersClient().getOrderByToken({ token }));
	return res?.order ? toView(res.order) : null;
}

export async function listOrders(account: string): Promise<OrderView[]> {
	const res = await ordersClient().listOrders({ account });
	return res.orders.map(toView);
}

export async function listKeys(account: string): Promise<KeyView[]> {
	const res = await ordersClient().listKeys({ account });
	return res.keys.map(toKeyView);
}

export type KeyFailure = "conflict" | "notFound";

async function keyOutcome(
	call: () => Promise<{ key?: Key }>,
): Promise<KeyView | { error: KeyFailure }> {
	try {
		const { key } = await call();
		return key ? toKeyView(key) : { error: "notFound" };
	} catch (err) {
		const code = ConnectError.from(err).code;
		if (code === Code.FailedPrecondition) return { error: "conflict" };
		if (code === Code.NotFound || code === Code.InvalidArgument)
			return { error: "notFound" };
		throw err;
	}
}

export const revealKey = (keyId: string, owner: KeyOwner) =>
	keyOutcome(() => ordersClient().revealKey({ keyId, owner }));

export const returnKey = (keyId: string, owner: KeyOwner) =>
	keyOutcome(() => ordersClient().returnKey({ keyId, owner }));

// Who is asking: the session's account and this browser's last order. A token
// comes only from the key page URL and is checked for shape here.
export async function keyOwner(token = ""): Promise<KeyOwner> {
	const [user, jar] = await Promise.all([getSession(), cookies()]);
	const last = jar.get(LAST_ORDER_COOKIE)?.value ?? "";
	return {
		account: user?.username ?? "",
		orderId: ORDER_ID.test(last) ? last : "",
		token: TOKEN.test(token) ? token : "",
	};
}
