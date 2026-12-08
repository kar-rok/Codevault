"use server";

import {
	type KeyFailure,
	type KeyOwner,
	type KeyView,
	keyOwner,
	orderByToken,
	type ReturnedKey,
	recordKeyRefund,
	returnKey as returnKeyBackend,
	revealKey as revealKeyBackend,
	viewableOrder,
} from "@/lib/orders/backend";
import { stripeClient } from "@/lib/stripe/client";
import { refundKeyToCard } from "@/lib/stripe/key-refund";

/** What the browser may say about itself: only the token from the key page URL. */
export type KeyClaim = { orderId?: string; token?: string };

export type KeyResult = KeyView | { error: KeyFailure; key?: KeyView };

// A conflict means the client's view is stale: send back the current state.
async function currentKey(
	keyId: string,
	owner: KeyOwner,
): Promise<KeyView | undefined> {
	const order = owner.token
		? await orderByToken(owner.token)
		: await viewableOrder(owner.orderId);
	return order?.keys.find((k) => k.id === keyId);
}

async function withCurrentState(
	res: KeyView | { error: KeyFailure },
	keyId: string,
	owner: KeyOwner,
): Promise<KeyResult> {
	if ("error" in res && res.error === "conflict") {
		return { ...res, key: await currentKey(keyId, owner) };
	}
	return res;
}

export async function revealKey(
	keyId: string,
	claim: KeyClaim,
): Promise<KeyResult> {
	const owner = await keyOwner(claim.token);
	return withCurrentState(await revealKeyBackend(keyId, owner), keyId, owner);
}

// Returns the key; a guest card order's refund then goes to the card. If
// Stripe is unreachable or unconfigured the key stays returned with the
// refund owed, and returning it again retries.
export async function returnKey(
	keyId: string,
	claim: KeyClaim,
): Promise<KeyResult> {
	const owner = await keyOwner(claim.token);
	const res = await returnKeyBackend(keyId, owner);
	if ("error" in res) return withCurrentState(res, keyId, owner);
	if (res.stripeRefundCents <= 0) return res.key;
	return refundToCard(res, owner);
}

async function refundToCard(
	returned: ReturnedKey,
	owner: KeyOwner,
): Promise<KeyResult> {
	const pending = { error: "refundPending" as const, key: returned.key };
	const stripe = stripeClient();
	if (!stripe) return pending;
	try {
		const refundId = await refundKeyToCard(stripe, {
			paymentIntentId: returned.paymentIntentId,
			keyId: returned.key.id,
			amountCents: returned.stripeRefundCents,
		});
		const recorded = await recordKeyRefund(returned.key.id, owner, refundId);
		return "error" in recorded ? pending : recorded;
	} catch (err) {
		console.error(
			"[keys] card refund failed:",
			err instanceof Error ? err.message : "unknown error",
		);
		return pending;
	}
}
