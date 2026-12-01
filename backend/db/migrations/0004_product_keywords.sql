-- +goose Up
-- Extra search terms per product (abbreviations, alternate names), e.g. "gta".
ALTER TABLE products ADD COLUMN keywords text[] NOT NULL DEFAULT '{}';

-- +goose Down
ALTER TABLE products DROP COLUMN keywords;
