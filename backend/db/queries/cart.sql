-- name: GetCart :one
-- A cart past its expiry reads as missing.
SELECT lines FROM carts WHERE user_id = sqlc.arg(user_id) AND expires_at > now();

-- name: UpsertCart :exec
-- Every write keeps the cart for 3 more days.
INSERT INTO carts (user_id, lines, expires_at)
VALUES (sqlc.arg(user_id), sqlc.arg(lines), now() + interval '3 days')
ON CONFLICT (user_id) DO UPDATE SET lines = EXCLUDED.lines, expires_at = EXCLUDED.expires_at;

-- name: DeleteCart :exec
DELETE FROM carts WHERE user_id = sqlc.arg(user_id);
