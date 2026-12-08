-- +goose Up
-- demo_expires_at is NULL for real users; demo users are deleted once it passes.
ALTER TABLE users
    ADD COLUMN demo_expires_at timestamptz,
    ADD COLUMN two_factor_enabled boolean NOT NULL DEFAULT false;

-- Better Auth's two-factor plugin; it encrypts secret and backup_codes itself.
CREATE TABLE two_factors (
    id text PRIMARY KEY,
    user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    secret text NOT NULL,
    backup_codes text NOT NULL,
    verified boolean NOT NULL DEFAULT true,
    failed_verification_count integer NOT NULL DEFAULT 0,
    locked_until timestamptz
);

CREATE TYPE wallet_kind AS ENUM ('top_up', 'purchase', 'refund', 'cashback', 'redeem');

-- The wallet is a ledger: the balance is the sum of a user's rows.
CREATE TABLE wallet_transactions (
    _id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    public_id text NOT NULL UNIQUE,
    user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind wallet_kind NOT NULL,
    amount_cents integer NOT NULL CHECK (amount_cents <> 0),
    order_id text, -- the order's public id
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_transactions_user_id_created_at_idx ON wallet_transactions (user_id, created_at DESC);

-- code_hash is the SHA-256 hex of the trimmed, upper-cased code.
CREATE TABLE redeem_codes (
    _id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code_hash text NOT NULL UNIQUE,
    amount_cents integer NOT NULL CHECK (amount_cents > 0),
    expires_at timestamptz
);

CREATE TABLE redeem_code_uses (
    code_id uuid NOT NULL REFERENCES redeem_codes (_id) ON DELETE CASCADE,
    user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    redeemed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (code_id, user_id)
);

CREATE TYPE ticket_status AS ENUM ('open', 'answered', 'closed');
CREATE TYPE ticket_author AS ENUM ('user', 'support');

CREATE TABLE support_tickets (
    _id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    public_id text NOT NULL UNIQUE,
    user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    subject text NOT NULL,
    status ticket_status NOT NULL DEFAULT 'open',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_tickets_user_id_updated_at_idx ON support_tickets (user_id, updated_at DESC);

CREATE TABLE ticket_messages (
    _id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id uuid NOT NULL REFERENCES support_tickets (_id) ON DELETE CASCADE,
    author ticket_author NOT NULL,
    body text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Prod is seeded once and never again, so the mock codes ship with the schema.
INSERT INTO redeem_codes (code_hash, amount_cents) VALUES
    (encode(sha256('CODEVAULT-5'::bytea), 'hex'), 500),
    (encode(sha256('CODEVAULT-10'::bytea), 'hex'), 1000),
    (encode(sha256('WELCOME-2026'::bytea), 'hex'), 250);

-- +goose Down
DROP TABLE ticket_messages;
DROP TABLE support_tickets;
DROP TYPE ticket_author;
DROP TYPE ticket_status;
DROP TABLE redeem_code_uses;
DROP TABLE redeem_codes;
DROP TABLE wallet_transactions;
DROP TYPE wallet_kind;
DROP TABLE two_factors;
ALTER TABLE users
    DROP COLUMN two_factor_enabled,
    DROP COLUMN demo_expires_at;
