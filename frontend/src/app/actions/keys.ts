"use server";

import {
	type KeyFailure,
	type KeyView,
	keyOwner,
	orderByToken,
	returnKey as returnKeyBackend,
	revealKey as revealKeyBackend,
	viewableOrder,
} from "@/lib/orders/backend";

/** What the browser may say about itself: only the token from the key page URL. */
export type KeyClaim = { orderId?: string; token?: string };

export type KeyResult = KeyView | { error: KeyFailure; key?: KeyView };

// A conflict means the client's view is stale: send back the current state.
async function currentKey(
	keyId: string,
	owner: { orderId: string; token: string },
): Promise<KeyView | undefined> {
	const order = owner.token
		? await orderByToken(owner.token)
		: await viewableOrder(owner.orderId);
	return order?.keys.find((k) => k.id === keyId);
}

async function run(
	call: typeof revealKeyBackend,
	keyId: string,
	claim: KeyClaim,
): Promise<KeyResult> {
	const owner = await keyOwner(claim.token);
	const res = await call(keyId, owner);
	if ("error" in res && res.error === "conflict") {
		return { ...res, key: await currentKey(keyId, owner) };
	}
	return res;
}

export const revealKey = async (keyId: string, claim: KeyClaim) =>
	run(revealKeyBackend, keyId, claim);

export const returnKey = async (keyId: string, claim: KeyClaim) =>
	run(returnKeyBackend, keyId, claim);
