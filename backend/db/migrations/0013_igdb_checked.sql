-- +goose Up
ALTER TABLE products ADD COLUMN igdb_checked_at timestamptz NULL;
-- +goose Down
ALTER TABLE products DROP COLUMN igdb_checked_at;
