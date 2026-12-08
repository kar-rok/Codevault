-- +goose Up
ALTER TABLE orders
    ADD COLUMN payment_intent_id text UNIQUE,
    ADD COLUMN emailed_at timestamptz,
    ADD COLUMN email_token_hash bytea UNIQUE;
-- paid_unfulfilled: paid through Stripe but no keys could be issued, so refunded.
ALTER TABLE orders DROP CONSTRAINT orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check
    CHECK (status IN ('incomplete', 'fulfilled', 'declined', 'paid_unfulfilled'));

-- Top-ups only; the UNIQUE makes a replayed webhook a no-op.
ALTER TABLE wallet_transactions ADD COLUMN payment_intent_id text UNIQUE;

-- Written in the same transaction as the settle or credit an event caused, so
-- a failed handling leaves no row and Stripe's retry runs again.
CREATE TABLE stripe_events (
    id text PRIMARY KEY,
    received_at timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE stripe_events;

ALTER TABLE wallet_transactions DROP COLUMN payment_intent_id;

-- The old check has no paid_unfulfilled; those orders were refunded, so declined is their nearest state.
UPDATE orders SET status = 'declined' WHERE status = 'paid_unfulfilled';
ALTER TABLE orders DROP CONSTRAINT orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check
    CHECK (status IN ('incomplete', 'fulfilled', 'declined'));

ALTER TABLE orders
    DROP COLUMN email_token_hash,
    DROP COLUMN emailed_at,
    DROP COLUMN payment_intent_id;
