import "server-only";
import { timestampDate } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError } from "@connectrpc/connect";
import { cookies } from "next/headers";
import type { Key, Order } from "@/gen/codevault/orders/v1/orders_service_pb";
import { type CartLine, getCart } from "@/lib/cart";
import { type DiscountReason, discountCode } from "@/lib/checkout/discount";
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
	/** What returning the key gives back (or gave back), cents; 0 for nothing. */
	refundCents: number;
	refundTo: "wallet" | "card" | "none";
	/** Returned to the card, Stripe refund not recorded yet. */
	refundOwed: boolean;
};

/** A key from the account's library, with its product cover. */
export type OwnedKey = KeyView & { imageKey: string | null };

export type KeyOwner = { orderId: string; token: string };

/** Why a declined or paid_unfulfilled order got no keys. */
export type OrderDeclineReason =
	| "bank_declined"
	| "discount_used"
	| "superseded"
	| "out_of_stock";

const DECLINE_REASONS: readonly string[] = [
	"bank_declined",
	"discount_used",
	"superseded",
	"out_of_stock",
] satisfies OrderDeclineReason[];

export type OrderView = {
	id: string;
	/** paid_unfulfilled: paid through Stripe without keys, so refunded. */
	status: "incomplete" | "fulfilled" | "declined" | "paid_unfulfilled";
	method: string;
	email: string;
	subtotalCents: number;
	/** Taken off the subtotal by discountCode; totalCents is net of it. */
	discountCents: number;
	discountCode: string;
	feeCents: number;
	totalCents: number;
	/** ISO time. */
	createdAt: string;
	/** ISO time money was taken; null if never, or paid before it was recorded. */
	paidAt: string | null;
	/** Null when unknown: older orders, or a status without one. */
	declineReason: OrderDeclineReason | null;
	/** Stripe PaymentIntent id; empty unless a Stripe payment started. */
	paymentIntentId: string;
	items: {
		slug: string;
		name: string;
		vendor: string;
		qty: number;
		unitCents: number;
		imageKey: string | null;
	}[];
	keys: OwnedKey[];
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
		refundCents: k.refundCents,
		refundTo:
			k.refundTo === "wallet" || k.refundTo === "card" ? k.refundTo : "none",
		refundOwed: k.refundOwed,
	};
}

const toOwnedKey = (k: Key): OwnedKey => ({
	...toKeyView(k),
	imageKey: k.productImageKey || null,
});

const toDeclineReason = (reason: string): OrderDeclineReason | null =>
	DECLINE_REASONS.includes(reason) ? (reason as OrderDeclineReason) : null;

function toView(o: Order): OrderView {
	return {
		id: o.id,
		status: o.status as OrderView["status"],
		method: o.method,
		email: o.email,
		subtotalCents: o.subtotalCents,
		discountCents: o.discountCents,
		discountCode: o.discountCode,
		feeCents: o.feeCents,
		totalCents: o.totalCents,
		createdAt: o.createdAt ? timestampDate(o.createdAt).toISOString() : "",
		paidAt: o.paidAt ? timestampDate(o.paidAt).toISOString() : null,
		declineReason: toDeclineReason(o.declineReason),
		paymentIntentId: o.paymentIntentId,
		items: o.items.map((i) => ({
			slug: i.productSlug,
			name: i.productName,
			vendor: i.vendor,
			qty: i.qty,
			unitCents: i.unitCents,
			imageKey: i.imageKey || null,
		})),
		keys: o.keys.map(toOwnedKey),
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

export type CreateOutcome =
	| { orderId: string; token: string }
	| { short: Shortfall[] }
	| { discountRefused: Exclude<DiscountReason, ""> };

// Creates an incomplete order for the visitor's cart from their hold, with
// their applied discount code. The backend re-checks the code and creates
// nothing when it no longer applies.
export async function createOrder(input: {
	method: MethodId;
	email: string;
}): Promise<CreateOutcome> {
	const [lines, holdId, code] = await Promise.all([
		getCart(),
		holdIdCookie(),
		discountCode(),
	]);
	const res = await ordersClient().createOrder({
		holdId,
		lines: toLines(lines),
		method: input.method,
		email: input.email,
		discountCode: code,
	});
	if (res.discountReason)
		return {
			discountRefused: res.discountReason as Exclude<DiscountReason, "">,
		};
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

export async function attachPaymentIntent(
	orderId: string,
	paymentIntentId: string,
): Promise<void> {
	await ordersClient().attachPaymentIntent({ orderId, paymentIntentId });
}

export type WalletPayment = "ok" | "insufficient" | "discount" | "conflict";

const WALLET_REFUSALS: Record<string, WalletPayment> = {
	insufficient: "insufficient",
	discount_used: "discount",
};

// Pays the session user's wallet order from their balance.
export async function payWithWallet(orderId: string): Promise<WalletPayment> {
	try {
		await ordersClient().payWithWallet({ orderId });
		return "ok";
	} catch (err) {
		const e = ConnectError.from(err);
		if (e.code !== Code.FailedPrecondition) throw err;
		return WALLET_REFUSALS[e.rawMessage] ?? "conflict";
	}
}

// Products bought together with slugs, best first; none when the backend fails.
export async function listBoughtTogether(
	slugs: string[],
	limit: number,
): Promise<string[]> {
	try {
		const res = await ordersClient().listBoughtTogether({
			productSlugs: slugs,
			limit,
		});
		return res.productSlugs;
	} catch (err) {
		console.error(
			"listBoughtTogether",
			err instanceof Error ? err.message : "unknown error",
		);
		return [];
	}
}

// The order if this visitor may see it: its account, or the guest browser that paid.
export async function viewableOrder(id: string): Promise<OrderView | null> {
	if (!ORDER_ID.test(id)) return null;
	const jar = await cookies();
	const last = jar.get(LAST_ORDER_COOKIE)?.value ?? "";
	const owner = {
		orderId: ORDER_ID.test(last) ? last : "",
		token: "",
	};
	const res = await orNull(() =>
		ordersClient().getOrder({ orderId: id, owner }),
	);
	return res?.order ? toView(res.order) : null;
}

// The session user's own order. Proves ownership with the session alone: a
// guest last-order cookie in this browser may belong to someone else.
export async function accountOrder(id: string): Promise<OrderView | null> {
	if (!ORDER_ID.test(id)) return null;
	const res = await orNull(() =>
		ordersClient().getOrder({ orderId: id, owner: { orderId: "", token: "" } }),
	);
	return res?.order ? toView(res.order) : null;
}

export async function orderByToken(token: string): Promise<OrderView | null> {
	if (!TOKEN.test(token)) return null;
	const res = await orNull(() => ordersClient().getOrderByToken({ token }));
	return res?.order ? toView(res.order) : null;
}

// The backend lists the session user's orders.
export async function listOrders(): Promise<OrderView[]> {
	const res = await ordersClient().listOrders({});
	return res.orders.map(toView);
}

// The session user's keys, newest order first.
export async function listKeys(): Promise<OwnedKey[]> {
	const res = await ordersClient().listKeys({});
	return res.keys.map(toOwnedKey);
}

export type KeyFailure = "conflict" | "notFound" | "refundPending";

async function keyOutcome<R extends { key?: Key }, T>(
	call: () => Promise<R>,
	shape: (key: KeyView, res: R) => T,
): Promise<T | { error: KeyFailure }> {
	try {
		const res = await call();
		return res.key ? shape(toKeyView(res.key), res) : { error: "notFound" };
	} catch (err) {
		const code = ConnectError.from(err).code;
		if (code === Code.FailedPrecondition) return { error: "conflict" };
		if (code === Code.NotFound || code === Code.InvalidArgument)
			return { error: "notFound" };
		throw err;
	}
}

export const revealKey = (keyId: string, owner: KeyOwner) =>
	keyOutcome(
		() => ordersClient().revealKey({ keyId, owner }),
		(key) => key,
	);

export type ReturnedKey = {
	key: KeyView;
	/** > 0 only while a card refund is owed: refund this through Stripe. */
	stripeRefundCents: number;
	paymentIntentId: string;
};

export const returnKey = (keyId: string, owner: KeyOwner) =>
	keyOutcome(
		() => ordersClient().returnKey({ keyId, owner }),
		(key, res): ReturnedKey => ({
			key,
			stripeRefundCents: res.stripeRefundCents,
			paymentIntentId: res.paymentIntentId,
		}),
	);

export const recordKeyRefund = (
	keyId: string,
	owner: KeyOwner,
	refundId: string,
) =>
	keyOutcome(
		() => ordersClient().recordKeyRefund({ keyId, owner, refundId }),
		(key) => key,
	);

// Who is asking: this browser's last order (the session rides in headers). A token
// comes only from the key page URL and is checked for shape here.
export async function keyOwner(token = ""): Promise<KeyOwner> {
	const jar = await cookies();
	const last = jar.get(LAST_ORDER_COOKIE)?.value ?? "";
	return {
		orderId: ORDER_ID.test(last) ? last : "",
		token: TOKEN.test(token) ? token : "",
	};
}
