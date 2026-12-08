-- +goose Up
ALTER TABLE orders
    ADD COLUMN paid_at timestamptz NULL,
    ADD COLUMN decline_reason text NULL
        CHECK (decline_reason IN ('bank_declined', 'discount_used', 'superseded', 'out_of_stock'));
-- +goose Down
ALTER TABLE orders DROP COLUMN decline_reason, DROP COLUMN paid_at;
