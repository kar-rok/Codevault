-- +goose Up
-- Seller names identify sellers on product pages, so two sellers can't share one.
ALTER TABLE sellers ADD CONSTRAINT sellers_name_key UNIQUE (name);

-- +goose Down
ALTER TABLE sellers DROP CONSTRAINT sellers_name_key;
