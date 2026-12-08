-- +goose Up
-- Images live in object storage; rows keep the object key (e.g. covers/elden-ring.webp), not a URL.
ALTER TABLE products RENAME COLUMN image_url TO image_key;
ALTER TABLE categories RENAME COLUMN image_url TO image_key;
-- Databases seeded before this point hold /placeholder/... paths to files that
-- never existed; as keys they would render broken images.
UPDATE products SET image_key = NULL WHERE image_key LIKE '/placeholder/%';
UPDATE categories SET image_key = NULL WHERE image_key LIKE '/placeholder/%';

-- +goose Down
-- The cleared placeholder paths are not restored: they pointed at nothing.
ALTER TABLE categories RENAME COLUMN image_key TO image_url;
ALTER TABLE products RENAME COLUMN image_key TO image_url;
