-- name: LockUserForWallet :one
-- Serialises wallet writes per user: Debit checks the balance under this lock.
SELECT id FROM users WHERE id = sqlc.arg(user_id) FOR UPDATE;

-- name: WalletBalance :one
SELECT COALESCE(sum(amount_cents), 0)::bigint AS balance_cents
FROM wallet_transactions WHERE user_id = sqlc.arg(user_id);

-- name: CountWalletTransactions :one
SELECT count(*) FROM wallet_transactions WHERE user_id = sqlc.arg(user_id);

-- name: InsertWalletTransaction :one
INSERT INTO wallet_transactions (public_id, user_id, kind, amount_cents, order_id)
VALUES (sqlc.arg(public_id), sqlc.arg(user_id), sqlc.arg(kind), sqlc.arg(amount_cents), sqlc.narg(order_id))
RETURNING *;

-- name: ListWalletTransactions :many
-- Newest first. The cursor is the (created_at, public_id) of the last row already
-- shown; NULL starts from the top. A NULL kind lists every kind.
SELECT * FROM wallet_transactions
WHERE user_id = sqlc.arg(user_id)
  AND (sqlc.narg(kind)::wallet_kind IS NULL OR kind = sqlc.narg(kind))
  AND (sqlc.narg(before_created_at)::timestamptz IS NULL
       OR (created_at, public_id) < (sqlc.narg(before_created_at), sqlc.narg(before_public_id)::text))
ORDER BY created_at DESC, public_id DESC
LIMIT sqlc.arg(max_rows);

-- name: WalletKindTotal :one
SELECT COALESCE(sum(amount_cents), 0)::bigint AS total_cents
FROM wallet_transactions WHERE user_id = sqlc.arg(user_id) AND kind = sqlc.arg(kind);

-- name: FindRedeemCode :one
-- Unknown and expired codes look the same to the caller.
SELECT * FROM redeem_codes
WHERE code_hash = sqlc.arg(code_hash) AND (expires_at IS NULL OR expires_at > now());

-- name: UseRedeemCode :execrows
-- 0 rows: this user already redeemed the code.
INSERT INTO redeem_code_uses (code_id, user_id) VALUES (sqlc.arg(code_id), sqlc.arg(user_id))
ON CONFLICT DO NOTHING;
