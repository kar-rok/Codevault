-- +goose Up
ALTER TABLE orders
    ADD COLUMN discount_code text NULL,
    ADD COLUMN discount_cents integer NOT NULL DEFAULT 0 CHECK (discount_cents >= 0);
-- A code is used once per buyer email: the check looks up fulfilled orders by both.
CREATE INDEX orders_buyer_email_discount_code_idx ON orders (buyer_email, discount_code)
    WHERE discount_code IS NOT NULL;
CREATE TABLE carts (
    user_id text PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    lines jsonb NOT NULL,
    expires_at timestamptz NOT NULL
);
-- +goose Down
DROP TABLE carts;
DROP INDEX orders_buyer_email_discount_code_idx;
ALTER TABLE orders DROP COLUMN discount_cents, DROP COLUMN discount_code;
