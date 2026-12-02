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
INSERT INTO orders (public_id, buyer_email, account, access_token_hash, method,
                    subtotal_cents, fee_cents, total_cents, hold_id)
VALUES (sqlc.arg(public_id), sqlc.arg(buyer_email), sqlc.narg(account), sqlc.arg(access_token_hash),
        sqlc.arg(method), sqlc.arg(subtotal_cents), sqlc.arg(fee_cents), sqlc.arg(total_cents),
        sqlc.narg(hold_id))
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
UPDATE orders SET status = sqlc.arg(status) WHERE _id = sqlc.arg(order_id);

-- name: GetOrderByPublicID :one
SELECT * FROM orders WHERE public_id = sqlc.arg(public_id);

-- name: GetOrderByTokenHash :one
SELECT * FROM orders WHERE access_token_hash = sqlc.arg(access_token_hash);

-- name: ListOrdersByAccount :many
SELECT * FROM orders WHERE account = sqlc.arg(account)
ORDER BY created_at DESC, _id;

-- name: ListOrderItems :many
SELECT oi._id, oi.offer_id, oi.qty, oi.unit_cents,
       p.slug AS product_slug, p.name AS product_name, v.name AS vendor_name
FROM order_items oi
JOIN offers o ON o._id = oi.offer_id
JOIN products p ON p._id = o.product_id
JOIN vendors v ON v._id = o.vendor_id
WHERE oi.order_id = sqlc.arg(order_id)
ORDER BY oi._id;

-- name: ListKeysByOrder :many
SELECT k._id, k.public_id, k.order_item_id, k.state, k.revealed_at, k.refunded_at,
       COALESCE(CASE WHEN k.state = 'revealed' THEN ks.code END, '')::text AS code,
       oi.unit_cents, p.slug AS product_slug, p.name AS product_name, v.name AS vendor_name
FROM keys k
JOIN key_stock ks ON ks._id = k.stock_id
JOIN order_items oi ON oi._id = k.order_item_id
JOIN offers o ON o._id = oi.offer_id
JOIN products p ON p._id = o.product_id
JOIN vendors v ON v._id = o.vendor_id
WHERE oi.order_id = sqlc.arg(order_id)
ORDER BY k._id;

-- name: ListKeysByAccount :many
SELECT k._id, k.public_id, k.order_item_id, k.state, k.revealed_at, k.refunded_at,
       COALESCE(CASE WHEN k.state = 'revealed' THEN ks.code END, '')::text AS code,
       oi.unit_cents, p.slug AS product_slug, p.name AS product_name, v.name AS vendor_name,
       ord.public_id AS order_public_id, ord.created_at AS order_created_at
FROM keys k
JOIN key_stock ks ON ks._id = k.stock_id
JOIN order_items oi ON oi._id = k.order_item_id
JOIN orders ord ON ord._id = oi.order_id
JOIN offers o ON o._id = oi.offer_id
JOIN products p ON p._id = o.product_id
JOIN vendors v ON v._id = o.vendor_id
WHERE ord.account = sqlc.arg(account)
ORDER BY ord.created_at DESC, k._id;

-- name: GetKeyByPublicID :one
SELECT k._id, k.public_id, k.state, k.revealed_at, k.refunded_at,
       COALESCE(CASE WHEN k.state = 'revealed' THEN ks.code END, '')::text AS code,
       oi.unit_cents, p.slug AS product_slug, p.name AS product_name, v.name AS vendor_name,
       ord._id AS order_id, ord.public_id AS order_public_id, ord.account AS order_account,
       ord.access_token_hash AS order_token_hash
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

-- name: ReleaseStockRow :exec
UPDATE key_stock SET state = 'available', hold_id = NULL WHERE _id = sqlc.arg(stock_id);

-- name: LockOrderByPublicID :one
SELECT _id, status, hold_id FROM orders WHERE public_id = sqlc.arg(public_id) FOR UPDATE;

-- name: DetachOrderHold :exec
UPDATE orders SET hold_id = NULL WHERE _id = sqlc.arg(order_id);

-- name: DeclineIncompleteOnHold :exec
-- A new attempt supersedes the hold's unsettled one, so it can't settle later.
UPDATE orders SET status = 'declined', hold_id = NULL
WHERE hold_id = sqlc.arg(hold_id) AND status = 'incomplete';
