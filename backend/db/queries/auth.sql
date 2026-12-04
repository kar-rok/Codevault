-- name: CreateUser :one
INSERT INTO users (id, name, email, email_verified, image)
VALUES (sqlc.arg(id), sqlc.arg(name), sqlc.arg(email), sqlc.arg(email_verified), sqlc.narg(image))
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
