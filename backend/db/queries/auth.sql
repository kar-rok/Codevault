-- name: CreateUser :one
INSERT INTO users (id, name, email, email_verified, image, demo_expires_at)
VALUES (sqlc.arg(id), sqlc.arg(name), sqlc.arg(email), sqlc.arg(email_verified), sqlc.narg(image),
        sqlc.narg(demo_expires_at))
RETURNING *;

-- name: GetUserByID :one
SELECT * FROM users WHERE id = sqlc.arg(id);

-- name: GetUserByEmail :one
SELECT * FROM users WHERE email = sqlc.arg(email);

-- name: UpdateUser :one
UPDATE users SET
    name = COALESCE(sqlc.narg(name), name),
    email = COALESCE(sqlc.narg(email), email),
    email_verified = COALESCE(sqlc.narg(email_verified), email_verified),
    image = COALESCE(sqlc.narg(image), image),
    two_factor_enabled = COALESCE(sqlc.narg(two_factor_enabled), two_factor_enabled),
    updated_at = now()
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: CreateSession :one
INSERT INTO sessions (id, user_id, token, expires_at, ip_address, user_agent)
VALUES (sqlc.arg(id), sqlc.arg(user_id), sqlc.arg(token), sqlc.arg(expires_at),
        sqlc.narg(ip_address), sqlc.narg(user_agent))
RETURNING *;

-- name: GetSessionByTokenHash :one
-- token holds the SHA-256 hex hash. Expired sessions are not returned.
SELECT * FROM sessions WHERE token = sqlc.arg(token_hash) AND expires_at > now();

-- name: ListSessionsByUser :many
SELECT * FROM sessions WHERE user_id = sqlc.arg(user_id) AND expires_at > now()
ORDER BY created_at DESC, id;

-- name: UpdateSession :one
UPDATE sessions SET
    expires_at = COALESCE(sqlc.narg(expires_at), expires_at),
    ip_address = COALESCE(sqlc.narg(ip_address), ip_address),
    user_agent = COALESCE(sqlc.narg(user_agent), user_agent),
    updated_at = now()
WHERE token = sqlc.arg(token_hash)
RETURNING *;

-- name: DeleteSessionByID :execrows
DELETE FROM sessions WHERE id = sqlc.arg(id);

-- name: DeleteSessionByTokenHash :execrows
DELETE FROM sessions WHERE token = sqlc.arg(token_hash);

-- name: DeleteSessionsByUser :execrows
DELETE FROM sessions WHERE user_id = sqlc.arg(user_id);

-- name: DeleteExpiredSessions :execrows
DELETE FROM sessions WHERE expires_at <= now();

-- name: CreateVerification :one
INSERT INTO verifications (id, identifier, value, expires_at)
VALUES (sqlc.arg(id), sqlc.arg(identifier), sqlc.arg(value), sqlc.arg(expires_at))
RETURNING *;

-- name: GetVerificationByIdentifier :one
-- Latest unexpired verification for the identifier.
SELECT * FROM verifications WHERE identifier = sqlc.arg(identifier) AND expires_at > now()
ORDER BY created_at DESC, id
LIMIT 1;

-- name: DeleteVerificationByID :execrows
DELETE FROM verifications WHERE id = sqlc.arg(id);

-- name: DeleteVerificationByIdentifier :execrows
DELETE FROM verifications WHERE identifier = sqlc.arg(identifier);

-- name: DeleteExpiredVerifications :execrows
DELETE FROM verifications WHERE expires_at <= now();

-- name: CreateAccount :one
INSERT INTO accounts (id, user_id, account_id, provider_id, access_token, refresh_token, id_token,
                      access_token_expires_at, refresh_token_expires_at, scope, password)
VALUES (sqlc.arg(id), sqlc.arg(user_id), sqlc.arg(account_id), sqlc.arg(provider_id),
        sqlc.narg(access_token), sqlc.narg(refresh_token), sqlc.narg(id_token),
        sqlc.narg(access_token_expires_at), sqlc.narg(refresh_token_expires_at),
        sqlc.narg(scope), sqlc.narg(password))
RETURNING *;

-- name: ListAccountsByUser :many
SELECT * FROM accounts WHERE user_id = sqlc.arg(user_id) ORDER BY created_at, id;

-- name: FindAccountsByProvider :many
SELECT * FROM accounts WHERE provider_id = sqlc.arg(provider_id) AND account_id = sqlc.arg(account_id)
ORDER BY created_at, id
LIMIT 2;

-- name: GetAccountByID :one
SELECT * FROM accounts WHERE id = sqlc.arg(id);

-- name: UpdateAccount :one
UPDATE accounts SET
    access_token = COALESCE(sqlc.narg(access_token), access_token),
    refresh_token = COALESCE(sqlc.narg(refresh_token), refresh_token),
    id_token = COALESCE(sqlc.narg(id_token), id_token),
    access_token_expires_at = COALESCE(sqlc.narg(access_token_expires_at), access_token_expires_at),
    refresh_token_expires_at = COALESCE(sqlc.narg(refresh_token_expires_at), refresh_token_expires_at),
    scope = COALESCE(sqlc.narg(scope), scope),
    updated_at = now()
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: DeleteAccountByID :execrows
DELETE FROM accounts WHERE id = sqlc.arg(id);

-- name: CreateTwoFactor :one
INSERT INTO two_factors (id, user_id, secret, backup_codes, verified)
VALUES (sqlc.arg(id), sqlc.arg(user_id), sqlc.arg(secret), sqlc.arg(backup_codes), sqlc.arg(verified))
RETURNING *;

-- name: GetTwoFactorByUser :one
SELECT * FROM two_factors WHERE user_id = sqlc.arg(user_id) ORDER BY id LIMIT 1;

-- name: GetTwoFactor :one
-- Unset guards (NULL) do not constrain.
SELECT * FROM two_factors
WHERE id = sqlc.arg(id)
  AND (sqlc.narg(guard_backup_codes)::text IS NULL OR backup_codes = sqlc.narg(guard_backup_codes))
  AND (sqlc.narg(guard_min_failed)::integer IS NULL OR failed_verification_count >= sqlc.narg(guard_min_failed))
  AND (sqlc.narg(guard_locked_until_not_after)::timestamptz IS NULL
       OR locked_until <= sqlc.narg(guard_locked_until_not_after));

-- name: UpdateTwoFactor :one
-- One statement, so increments and guarded swaps are atomic. Unset guards (NULL) do not constrain.
UPDATE two_factors SET
    secret = COALESCE(sqlc.narg(secret), secret),
    backup_codes = COALESCE(sqlc.narg(backup_codes), backup_codes),
    verified = COALESCE(sqlc.narg(verified), verified),
    failed_verification_count = COALESCE(sqlc.narg(failed_verification_count)::integer, failed_verification_count)
        + sqlc.arg(failed_increment)::integer,
    locked_until = CASE WHEN sqlc.arg(clear_locked_until)::boolean THEN NULL
                        ELSE COALESCE(sqlc.narg(locked_until), locked_until) END
WHERE id = sqlc.arg(id)
  AND (sqlc.narg(guard_backup_codes)::text IS NULL OR backup_codes = sqlc.narg(guard_backup_codes))
  AND (sqlc.narg(guard_min_failed)::integer IS NULL OR failed_verification_count >= sqlc.narg(guard_min_failed))
  AND (sqlc.narg(guard_locked_until_not_after)::timestamptz IS NULL
       OR locked_until <= sqlc.narg(guard_locked_until_not_after))
RETURNING *;

-- name: DeleteTwoFactorsByUser :execrows
DELETE FROM two_factors WHERE user_id = sqlc.arg(user_id);

-- name: LockUserOrders :exec
-- Payments lock an order before its user; deleting a user takes the same
-- order so a payment racing the delete waits instead of deadlocking.
SELECT 1 FROM orders WHERE user_id = sqlc.arg(user_id) ORDER BY _id FOR UPDATE;

-- name: LockDemoUser :one
-- Locks a demo user's row; no row for a real user.
SELECT id, email FROM users WHERE id = sqlc.arg(id) AND demo_expires_at IS NOT NULL FOR UPDATE;

-- name: DeleteDemoUser :execrows
DELETE FROM users WHERE id = sqlc.arg(id) AND demo_expires_at IS NOT NULL;

-- name: ListExpiredDemoUsers :many
SELECT id FROM users WHERE demo_expires_at < now() ORDER BY demo_expires_at LIMIT sqlc.arg(max_rows);
