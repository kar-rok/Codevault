-- +goose Up
-- The Stripe refund of a guest card order's returned key. NULL on a refunded
-- card key means the refund is still owed (the return retries it).
ALTER TABLE keys ADD COLUMN stripe_refund_id text NULL;

-- +goose Down
ALTER TABLE keys DROP COLUMN stripe_refund_id;
