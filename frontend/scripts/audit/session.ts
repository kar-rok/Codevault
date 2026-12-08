// Signed-in sessions for the audit stack. Production refuses Turnstile test
// keys, so the audit cannot sign in through the form: it inserts a session
// row the way backend/internal/testdb NewSession does and signs the cookie
// like Better Auth (better-call signCookieValue).
import { execFileSync } from "node:child_process";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { AUDIT } from "./env";

export const SEEDED_USER = "u-test-user";
export const SESSION_COOKIE = "better-auth.session_token";

export type Cookie = { name: string; value: string };

export type OtherUser = {
	userId: string;
	orderId: string;
	ticketId: string;
	keyId: string;
};

const OTHER: OtherUser = {
	userId: "u-audit-other",
	orderId: "o-auditother01",
	ticketId: "tkt-auditother01",
	keyId: "k-auditother01",
};

export function sql(query: string): string {
	return execFileSync(
		"docker",
		[
			"compose",
			"-p",
			AUDIT.composeProject,
			"-f",
			AUDIT.composeFile,
			"exec",
			"-T",
			"postgres",
			"psql",
			"-v",
			"ON_ERROR_STOP=1",
			"-U",
			"codevault",
			"-d",
			"codevault",
			"-At",
		],
		{ input: query, encoding: "utf8" },
	).trim();
}

const literal = (s: string) => `'${s.replaceAll("'", "''")}'`;

export async function signedInCookie(userId: string): Promise<Cookie> {
	const token = randomBytes(24).toString("base64url");
	const hash = createHash("sha256").update(token).digest("hex");
	sql(`INSERT INTO sessions (id, user_id, token, expires_at)
		VALUES (${literal(`s-audit-${token.slice(0, 12)}`)}, ${literal(userId)}, ${literal(hash)}, now() + interval '1 day');`);
	const signature = createHmac("sha256", AUDIT.authSecret)
		.update(token)
		.digest("base64");
	return {
		name: SESSION_COOKIE,
		value: encodeURIComponent(`${token}.${signature}`),
	};
}

export const cookieHeader = (c: Cookie) => `${c.name}=${c.value}`;

// A second user owning one order, key and ticket, so access checks have
// someone else's ids to try. Idempotent.
export async function secondUser(): Promise<OtherUser> {
	const o = OTHER;
	sql(`
INSERT INTO users (id, name, email, email_verified)
	VALUES (${literal(o.userId)}, 'audit_other', 'audit_other@example.com', true)
	ON CONFLICT DO NOTHING;
INSERT INTO support_tickets (public_id, user_id, subject)
	VALUES (${literal(o.ticketId)}, ${literal(o.userId)}, 'Audit: someone else''s ticket')
	ON CONFLICT DO NOTHING;
WITH offer AS (SELECT _id, price_cents FROM offers ORDER BY _id LIMIT 1),
ord AS (
	INSERT INTO orders (public_id, buyer_email, user_id, access_token_hash, method,
		subtotal_cents, fee_cents, total_cents, status)
	SELECT ${literal(o.orderId)}, 'audit_other@example.com', ${literal(o.userId)},
		sha256('audit-other-order'::bytea), 'wallet', price_cents, 0, price_cents, 'fulfilled'
	FROM offer
	ON CONFLICT DO NOTHING
	RETURNING _id
),
item AS (
	INSERT INTO order_items (order_id, offer_id, qty, unit_cents)
	SELECT ord._id, offer._id, 1, offer.price_cents FROM ord, offer
	RETURNING _id
),
stock AS (
	INSERT INTO key_stock (offer_id, code, state)
	SELECT offer._id, 'AUDIT-OTHER-KEY', 'sold' FROM offer, ord
	RETURNING _id
)
INSERT INTO keys (public_id, order_item_id, stock_id)
	SELECT ${literal(o.keyId)}, item._id, stock._id FROM item, stock;
`);
	return o;
}

// Orders of the seeded user, so the crawl reaches their details pages from
// the orders list: one fulfilled with a key, one declined by the bank.
// Idempotent.
export function seededUserOrders(): void {
	const u = literal(SEEDED_USER);
	sql(`
WITH offer AS (SELECT _id, price_cents FROM offers ORDER BY _id LIMIT 1),
ord AS (
	INSERT INTO orders (public_id, buyer_email, user_id, access_token_hash, method,
		subtotal_cents, fee_cents, total_cents, status, paid_at)
	SELECT 'o-auditowner01', 'test_user@example.com', ${u},
		sha256('audit-owner-order'::bytea), 'wallet', price_cents, 0, price_cents, 'fulfilled', now()
	FROM offer
	ON CONFLICT DO NOTHING
	RETURNING _id
),
item AS (
	INSERT INTO order_items (order_id, offer_id, qty, unit_cents)
	SELECT ord._id, offer._id, 1, offer.price_cents FROM ord, offer
	RETURNING _id
),
stock AS (
	INSERT INTO key_stock (offer_id, code, state)
	SELECT offer._id, 'AUDIT-OWNER-KEY', 'sold' FROM offer, ord
	RETURNING _id
)
INSERT INTO keys (public_id, order_item_id, stock_id)
	SELECT 'k-auditowner01', item._id, stock._id FROM item, stock;
WITH offer AS (SELECT _id, price_cents FROM offers ORDER BY _id LIMIT 1),
ord AS (
	INSERT INTO orders (public_id, buyer_email, user_id, access_token_hash, method,
		subtotal_cents, fee_cents, total_cents, status, decline_reason)
	SELECT 'o-auditowner02', 'test_user@example.com', ${u},
		sha256('audit-owner-declined'::bytea), 'bank-seb', price_cents, 0, price_cents,
		'declined', 'bank_declined'
	FROM offer
	ON CONFLICT DO NOTHING
	RETURNING _id
)
INSERT INTO order_items (order_id, offer_id, qty, unit_cents)
	SELECT ord._id, offer._id, 1, offer.price_cents FROM ord, offer;
`);
}

// Bun sets import.meta.main; @types/node 20 does not declare it.
if ((import.meta as { main?: boolean }).main) {
	const cookie = await signedInCookie(SEEDED_USER);
	console.log(cookieHeader(cookie));
}
