import { randomBytes } from "node:crypto";

// One-time tokens for the mock-bank payment form: a double submit can't pay
// twice. Stripe payments use idempotency keys instead.
const TTL_MS = 30 * 60_000;
const g = globalThis as { __cvNonces?: Map<string, number> };
const store = () => {
	g.__cvNonces ??= new Map();
	return g.__cvNonces;
};

export function issueNonce(now = Date.now()): string {
	for (const [k, exp] of store()) if (exp <= now) store().delete(k);
	const nonce = randomBytes(16).toString("base64url");
	store().set(nonce, now + TTL_MS);
	return nonce;
}

// True once per issued, unexpired nonce.
export function consumeNonce(nonce: string, now = Date.now()): boolean {
	const exp = store().get(nonce);
	store().delete(nonce);
	return exp !== undefined && exp > now;
}
