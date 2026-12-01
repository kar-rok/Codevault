-- +goose Up
-- Products are sold by many sellers: price and seller move to offers.
ALTER TABLE sellers
    ADD COLUMN rating numeric(4, 2) NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 10),
    ADD COLUMN refund_count integer NOT NULL DEFAULT 0 CHECK (refund_count >= 0),
    ADD COLUMN purchase_count integer NOT NULL DEFAULT 0 CHECK (purchase_count >= 0),
    ADD COLUMN verified boolean NOT NULL DEFAULT false;

ALTER TABLE products RENAME COLUMN slug_id TO slug;
ALTER TABLE products RENAME CONSTRAINT products_slug_id_key TO products_slug_key;
ALTER TABLE products
    ADD CONSTRAINT products_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 128),
    ADD COLUMN description text NOT NULL DEFAULT '',
    ADD COLUMN languages text[] NOT NULL DEFAULT '{}',
    ADD COLUMN release_date date,
    ADD COLUMN publisher text,
    ADD COLUMN developers text[] NOT NULL DEFAULT '{}',
    ADD COLUMN min_specs jsonb;

CREATE TABLE offers (
    _id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id uuid NOT NULL REFERENCES products (_id) ON DELETE CASCADE,
    seller_id uuid NOT NULL REFERENCES sellers (_id) ON DELETE RESTRICT,
    price_cents integer NOT NULL CHECK (price_cents >= 0),
    UNIQUE (product_id, seller_id)
);
CREATE INDEX offers_seller_id_idx ON offers (seller_id);

-- Existing rows become each product's first offer.
INSERT INTO offers (product_id, seller_id, price_cents)
SELECT _id, seller_id, price_cents FROM products;

DROP INDEX products_seller_id_idx;
ALTER TABLE products DROP COLUMN price_cents, DROP COLUMN seller_id;

-- +goose Down
-- Lossy: keeps one offer per product (cheapest). Mock data only.
ALTER TABLE products
    ADD COLUMN price_cents integer CHECK (price_cents >= 0),
    ADD COLUMN seller_id uuid REFERENCES sellers (_id) ON DELETE RESTRICT;
UPDATE products p SET price_cents = o.price_cents, seller_id = o.seller_id
FROM (SELECT DISTINCT ON (product_id) product_id, price_cents, seller_id
      FROM offers ORDER BY product_id, price_cents) o
WHERE o.product_id = p._id;
DELETE FROM products WHERE seller_id IS NULL;
ALTER TABLE products ALTER COLUMN price_cents SET NOT NULL, ALTER COLUMN seller_id SET NOT NULL;
CREATE INDEX products_seller_id_idx ON products (seller_id);
DROP TABLE offers;

ALTER TABLE products
    DROP CONSTRAINT products_slug_format,
    DROP COLUMN description, DROP COLUMN languages, DROP COLUMN release_date,
    DROP COLUMN publisher, DROP COLUMN developers, DROP COLUMN min_specs;
ALTER TABLE products RENAME CONSTRAINT products_slug_key TO products_slug_id_key;
ALTER TABLE products RENAME COLUMN slug TO slug_id;

ALTER TABLE sellers
    DROP COLUMN rating, DROP COLUMN refund_count, DROP COLUMN purchase_count, DROP COLUMN verified;
