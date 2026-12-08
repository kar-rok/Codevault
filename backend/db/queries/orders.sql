-- name: UpsertHold :one
INSERT INTO holds (public_id, expires_at)
VALUES (sqlc.arg(public_id), sqlc.arg(expires_at))
ON CONFLICT (public_id) DO UPDATE SET expires_at = EXCLUDED.expires_at
RETURNING _id, public_id, expires_at;

-- name: GetHoldByPublicID :one
SELECT _id, public_id, expires_at FROM holds WHERE public_id = sqlc.arg(public_id);

-- name: ExtendHold :exec
UPDATE holds SET expires_at = sqlc.arg(expires_at) WHERE _id = sqlc.arg(hold_id);

-- name: ResolveOffer :one
SELECT o._id AS offer_id, o.price_cents, o.product_id
FROM offers o
JOIN products p ON p._id = o.product_id
JOIN vendors v ON v._id = o.vendor_id
WHERE p.slug = sqlc.arg(slug) AND v.name = sqlc.arg(vendor_name);

-- name: ListHeldStock :many
-- Locks the rows so a concurrent taker of an expired hold cannot grab them mid-refresh.
SELECT ks._id, ks.offer_id, p.slug AS product_slug FROM key_stock ks
JOIN offers o ON o._id = ks.offer_id
JOIN products p ON p._id = o.product_id
WHERE ks.hold_id = sqlc.arg(hold_id) AND ks.state = 'reserved'
ORDER BY ks.offer_id, ks._id
FOR UPDATE OF ks;

-- name: LockFreeStock :many
-- Free = available, or reserved by a hold that has expired.
SELECT ks._id FROM key_stock ks
LEFT JOIN holds h ON h._id = ks.hold_id
WHERE ks.offer_id = sqlc.arg(offer_id)
  AND (ks.state = 'available' OR (ks.state = 'reserved' AND h.expires_at <= sqlc.arg(now)::timestamptz))
ORDER BY ks._id
LIMIT sqlc.arg(row_limit)
FOR UPDATE OF ks SKIP LOCKED;

-- name: ReserveStock :exec
UPDATE key_stock SET state = 'reserved', hold_id = sqlc.arg(hold_id)
WHERE _id = ANY(sqlc.arg(ids)::uuid[]);

-- name: ReleaseStock :exec
UPDATE key_stock SET state = 'available', hold_id = NULL
WHERE _id = ANY(sqlc.arg(ids)::uuid[]) AND state = 'reserved';

-- name: ReleaseHoldStock :exec
UPDATE key_stock SET state = 'available', hold_id = NULL
WHERE hold_id = sqlc.arg(hold_id) AND state = 'reserved';

-- name: SellHeldStock :many
UPDATE key_stock SET state = 'sold'
WHERE hold_id = sqlc.arg(hold_id) AND state = 'reserved'
RETURNING _id, offer_id;

-- name: CountFreeStockByOffer :many
-- Free stock per offer of the given products; expired holds count as free.
SELECT o.product_id, o._id AS offer_id, count(f._id)::int AS free
FROM offers o
LEFT JOIN (
    SELECT ks._id, ks.offer_id FROM key_stock ks
    LEFT JOIN holds h ON h._id = ks.hold_id
    WHERE ks.state = 'available' OR (ks.state = 'reserved' AND h.expires_at <= sqlc.arg(now)::timestamptz)
) f ON f.offer_id = o._id
WHERE o.product_id = ANY(sqlc.arg(product_ids)::uuid[])
GROUP BY o.product_id, o._id;

-- name: InsertOrder :one
INSERT INTO orders (public_id, buyer_email, user_id, access_token_hash, method,
                    subtotal_cents, fee_cents, total_cents, hold_id, discount_code, discount_cents)
VALUES (sqlc.arg(public_id), sqlc.arg(buyer_email), sqlc.narg(user_id), sqlc.arg(access_token_hash),
        sqlc.arg(method), sqlc.arg(subtotal_cents), sqlc.arg(fee_cents), sqlc.arg(total_cents),
        sqlc.narg(hold_id), sqlc.narg(discount_code), sqlc.arg(discount_cents))
RETURNING _id, created_at;

-- name: InsertOrderItem :one
INSERT INTO order_items (order_id, offer_id, qty, unit_cents)
VALUES (sqlc.arg(order_id), sqlc.arg(offer_id), sqlc.arg(qty), sqlc.arg(unit_cents))
RETURNING _id;

-- name: InsertKey :one
INSERT INTO keys (public_id, order_item_id, stock_id)
VALUES (sqlc.arg(public_id), sqlc.arg(order_item_id), sqlc.arg(stock_id))
RETURNING _id;

-- name: SetOrderStatus :exec
-- paid_at marks when money was taken: the order is fulfilled or paid without keys.
UPDATE orders SET status = sqlc.arg(status)::text,
    decline_reason = sqlc.narg(decline_reason),
    paid_at = CASE WHEN sqlc.arg(status)::text IN ('fulfilled', 'paid_unfulfilled') THEN now() ELSE paid_at END
WHERE _id = sqlc.arg(order_id);

-- name: GetOrderByPublicID :one
SELECT * FROM orders WHERE public_id = sqlc.arg(public_id);

-- name: GetOrderByTokenHash :one
-- Either token opens the order: the checkout one, or the one minted for the purchase email.
SELECT * FROM orders
WHERE access_token_hash = sqlc.arg(token_hash) OR email_token_hash = sqlc.arg(token_hash);

-- name: ListOrdersByUser :many
SELECT * FROM orders WHERE user_id = sqlc.arg(user_id)
ORDER BY created_at DESC, _id;

-- name: ListOrderItems :many
SELECT oi._id, oi.offer_id, oi.qty, oi.unit_cents,
       p.slug AS product_slug, p.name AS product_name, p.image_key AS product_image_key, v.name AS vendor_name
FROM order_items oi
JOIN offers o ON o._id = oi.offer_id
JOIN products p ON p._id = o.product_id
JOIN vendors v ON v._id = o.vendor_id
WHERE oi.order_id = sqlc.arg(order_id)
ORDER BY oi._id;

-- name: ListKeysByOrder :many
SELECT k._id, k.public_id, k.order_item_id, k.state, k.revealed_at, k.refunded_at,
       COALESCE(CASE WHEN k.state = 'revealed' THEN ks.code END, '')::text AS code,
       oi.unit_cents, p.slug AS product_slug, p.name AS product_name, p.image_key AS product_image_key, v.name AS vendor_name,
       ord.user_id AS order_user_id, ord.subtotal_cents AS order_subtotal_cents, ord.discount_cents AS order_discount_cents,
       (ord.method = 'wallet' OR ord.payment_intent_id IS NOT NULL)::bool AS order_paid_money,
       (ord.payment_intent_id IS NOT NULL)::bool AS order_paid_by_card,
       k.stripe_refund_id
FROM keys k
JOIN key_stock ks ON ks._id = k.stock_id
JOIN order_items oi ON oi._id = k.order_item_id
JOIN orders ord ON ord._id = oi.order_id
JOIN offers o ON o._id = oi.offer_id
JOIN products p ON p._id = o.product_id
JOIN vendors v ON v._id = o.vendor_id
WHERE oi.order_id = sqlc.arg(order_id)
ORDER BY k._id;

-- name: ListKeysByUser :many
SELECT k._id, k.public_id, k.order_item_id, k.state, k.revealed_at, k.refunded_at,
       COALESCE(CASE WHEN k.state = 'revealed' THEN ks.code END, '')::text AS code,
       oi.unit_cents, p.slug AS product_slug, p.name AS product_name, p.image_key AS product_image_key, v.name AS vendor_name,
       ord.public_id AS order_public_id, ord.created_at AS order_created_at,
       ord.user_id AS order_user_id, ord.subtotal_cents AS order_subtotal_cents, ord.discount_cents AS order_discount_cents,
       (ord.method = 'wallet' OR ord.payment_intent_id IS NOT NULL)::bool AS order_paid_money,
       (ord.payment_intent_id IS NOT NULL)::bool AS order_paid_by_card,
       k.stripe_refund_id
FROM keys k
JOIN key_stock ks ON ks._id = k.stock_id
JOIN order_items oi ON oi._id = k.order_item_id
JOIN orders ord ON ord._id = oi.order_id
JOIN offers o ON o._id = oi.offer_id
JOIN products p ON p._id = o.product_id
JOIN vendors v ON v._id = o.vendor_id
WHERE ord.user_id = sqlc.arg(user_id)
ORDER BY ord.created_at DESC, k._id;

-- name: GetKeyByPublicID :one
SELECT k._id, k.public_id, k.state, k.revealed_at, k.refunded_at,
       COALESCE(CASE WHEN k.state = 'revealed' THEN ks.code END, '')::text AS code,
       oi.unit_cents, p.slug AS product_slug, p.name AS product_name, p.image_key AS product_image_key, v.name AS vendor_name,
       ord._id AS order_id, ord.public_id AS order_public_id, ord.user_id AS order_user_id,
       ord.subtotal_cents AS order_subtotal_cents, ord.discount_cents AS order_discount_cents,
       ord.access_token_hash AS order_token_hash, ord.email_token_hash AS order_email_token_hash,
       (ord.method = 'wallet' OR ord.payment_intent_id IS NOT NULL)::bool AS order_paid_money,
       (ord.payment_intent_id IS NOT NULL)::bool AS order_paid_by_card,
       ord.payment_intent_id AS order_payment_intent_id, k.stripe_refund_id
FROM keys k
JOIN key_stock ks ON ks._id = k.stock_id
JOIN order_items oi ON oi._id = k.order_item_id
JOIN orders ord ON ord._id = oi.order_id
JOIN offers o ON o._id = oi.offer_id
JOIN products p ON p._id = o.product_id
JOIN vendors v ON v._id = o.vendor_id
WHERE k.public_id = sqlc.arg(public_id);

-- name: RevealKey :one
-- Only the first reveal wins; the code is returned from this path only.
UPDATE keys k SET state = 'revealed', revealed_at = now()
FROM key_stock ks, order_items oi
WHERE k.public_id = sqlc.arg(public_id) AND k.state = 'unrevealed'
  AND ks._id = k.stock_id AND oi.order_id = sqlc.arg(order_id) AND oi._id = k.order_item_id
RETURNING k._id, k.public_id, ks.code, k.revealed_at;

-- name: RefundKey :one
-- Only an unrevealed key can be returned; reveal and return cannot both win.
UPDATE keys k SET state = 'refunded', refunded_at = now()
WHERE k.public_id = sqlc.arg(public_id) AND k.state = 'unrevealed'
  AND k.order_item_id IN (SELECT _id FROM order_items WHERE order_id = sqlc.arg(order_id))
RETURNING k._id, k.public_id, k.stock_id, k.refunded_at;

-- name: RecordKeyRefund :execrows
-- Records a returned card key's Stripe refund once; a second id changes nothing.
UPDATE keys SET stripe_refund_id = sqlc.arg(stripe_refund_id)
WHERE public_id = sqlc.arg(public_id) AND state = 'refunded' AND stripe_refund_id IS NULL;

-- name: ReleaseStockRow :exec
UPDATE key_stock SET state = 'available', hold_id = NULL WHERE _id = sqlc.arg(stock_id);

-- name: LockOrderByPublicID :one
SELECT _id, public_id, status, hold_id, user_id, method, total_cents, payment_intent_id, buyer_email, discount_code
FROM orders WHERE public_id = sqlc.arg(public_id) FOR UPDATE;

-- name: LockOrderByPaymentIntent :one
SELECT _id, public_id, status, hold_id, user_id, method, total_cents, payment_intent_id, buyer_email, discount_code
FROM orders WHERE payment_intent_id = sqlc.arg(payment_intent_id) FOR UPDATE;

-- name: SetOrderPaymentIntent :exec
UPDATE orders SET payment_intent_id = sqlc.arg(payment_intent_id) WHERE _id = sqlc.arg(order_id);

-- name: InsertStripeEvent :execrows
INSERT INTO stripe_events (id) VALUES (sqlc.arg(id)) ON CONFLICT (id) DO NOTHING;

-- name: DeleteStripeEvent :exec
DELETE FROM stripe_events WHERE id = sqlc.arg(id);

-- name: ClaimOrderEmail :execrows
-- Only the first claim of a fulfilled order wins.
UPDATE orders SET emailed_at = now(), email_token_hash = sqlc.arg(email_token_hash)
WHERE public_id = sqlc.arg(public_id) AND status = 'fulfilled' AND emailed_at IS NULL;

-- name: GetOrderEmailState :one
SELECT status, emailed_at FROM orders WHERE public_id = sqlc.arg(public_id);

-- name: LockTopUpUser :one
-- Holds the user against a concurrent delete (demo cleanup) and serialises their top-ups.
SELECT id FROM users WHERE id = sqlc.arg(user_id) FOR UPDATE;

-- name: TopUpCredited :one
SELECT EXISTS (SELECT 1 FROM wallet_transactions WHERE payment_intent_id = sqlc.arg(payment_intent_id));

-- name: TagNewTopUp :execrows
-- Every top-up is tagged in the transaction that credits it, so the user's one
-- untagged top-up row is the one just credited.
UPDATE wallet_transactions SET payment_intent_id = sqlc.arg(payment_intent_id)
WHERE user_id = sqlc.arg(user_id) AND kind = 'top_up' AND payment_intent_id IS NULL;

-- name: RefundUnrevealedKeysByUser :many
UPDATE keys k SET state = 'refunded', refunded_at = now()
FROM order_items oi, orders o
WHERE oi._id = k.order_item_id AND o._id = oi.order_id
  AND o.user_id = sqlc.arg(user_id) AND k.state = 'unrevealed'
RETURNING k.stock_id;

-- name: ReleaseSoldStock :exec
UPDATE key_stock SET state = 'available', hold_id = NULL
WHERE _id = ANY(sqlc.arg(ids)::uuid[]) AND state = 'sold';

-- name: DetachOrderHold :exec
UPDATE orders SET hold_id = NULL WHERE _id = sqlc.arg(order_id);

-- name: DeclineIncompleteOnHold :exec
-- A new attempt supersedes the hold's unsettled one, so it can't settle later.
UPDATE orders SET status = 'declined', decline_reason = 'superseded', hold_id = NULL
WHERE hold_id = sqlc.arg(hold_id) AND status = 'incomplete';

-- name: LockFreeStockByProduct :one
-- The cheapest free key of a product; expired holds count as free.
SELECT ks._id, ks.offer_id, o.price_cents FROM key_stock ks
JOIN offers o ON o._id = ks.offer_id
JOIN products p ON p._id = o.product_id
LEFT JOIN holds h ON h._id = ks.hold_id
WHERE p.slug = sqlc.arg(slug)
  AND (ks.state = 'available' OR (ks.state = 'reserved' AND h.expires_at <= now()))
ORDER BY o.price_cents, ks._id
LIMIT 1
FOR UPDATE OF ks SKIP LOCKED;

-- name: SellStockRow :exec
UPDATE key_stock SET state = 'sold', hold_id = NULL WHERE _id = sqlc.arg(stock_id);

-- name: GetCodeSale :one
-- Codes match case-insensitively; the upper-cased code is the canonical one.
SELECT upper(code)::text AS code, discount_kind, discount_value, min_purchase_cents, starts_at, ends_at
FROM sales
WHERE kind = 'code' AND upper(code) = upper(sqlc.arg(code)::text)
ORDER BY code
LIMIT 1;

-- name: LockDiscountEmail :exec
-- Serialises discount checks for one buyer email until the transaction ends.
SELECT pg_advisory_xact_lock(hashtext(lower(sqlc.arg(email)::text)));

-- name: DiscountCodeUsed :one
SELECT EXISTS (
    SELECT 1 FROM orders
    WHERE buyer_email = sqlc.arg(email) AND discount_code = sqlc.arg(code)
      AND status = 'fulfilled' AND public_id <> sqlc.arg(except_order)
);

-- name: GetOrderDiscount :one
SELECT buyer_email, discount_code FROM orders WHERE public_id = sqlc.arg(public_id);

-- name: GetOrderDiscountByPaymentIntent :one
SELECT buyer_email, discount_code FROM orders WHERE payment_intent_id = sqlc.arg(payment_intent_id);

-- name: GetUserEmail :one
SELECT email FROM users WHERE id = sqlc.arg(id);

-- name: ListBoughtTogether :many
-- Products in the same fulfilled orders as any of slugs, most shared orders first.
SELECT p2.slug::text AS slug
FROM orders ord
JOIN order_items oi1 ON oi1.order_id = ord._id
JOIN offers of1 ON of1._id = oi1.offer_id
JOIN products p1 ON p1._id = of1.product_id
JOIN order_items oi2 ON oi2.order_id = ord._id
JOIN offers of2 ON of2._id = oi2.offer_id
JOIN products p2 ON p2._id = of2.product_id
WHERE ord.status = 'fulfilled'
  AND p1.slug = ANY(sqlc.arg(slugs)::text[])
  AND NOT (p2.slug = ANY(sqlc.arg(slugs)::text[]))
GROUP BY p2.slug
ORDER BY count(DISTINCT ord._id) DESC, p2.slug
LIMIT sqlc.arg(row_limit);
