-- +goose Up
CREATE TYPE product_type AS ENUM ('digital_key', 'direct_top_up');
CREATE TYPE platform AS ENUM ('steam', 'psn', 'xbox', 'nintendo', 'ea', 'ubisoft', 'other');
CREATE TYPE sale_kind AS ENUM ('global', 'code', 'personal');
CREATE TYPE discount_kind AS ENUM ('percent', 'amount_off');

CREATE TABLE sellers (
    _id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL
);

CREATE TABLE categories (
    _id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug text NOT NULL UNIQUE,
    title text NOT NULL,
    image_url text
);

CREATE TABLE regions (
    _id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    key text NOT NULL UNIQUE,
    name text NOT NULL,
    countries text[] NOT NULL
);

CREATE TABLE products (
    _id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug_id text NOT NULL UNIQUE,
    name text NOT NULL,
    type product_type NOT NULL,
    platform platform NOT NULL,
    image_url text,
    price_cents integer NOT NULL CHECK (price_cents >= 0),
    supported_countries text[] NOT NULL DEFAULT '{}',
    seller_id uuid NOT NULL REFERENCES sellers (_id) ON DELETE RESTRICT
);
CREATE INDEX products_seller_id_idx ON products (seller_id);

CREATE TABLE product_categories (
    product_id uuid NOT NULL REFERENCES products (_id) ON DELETE CASCADE,
    category_id uuid NOT NULL REFERENCES categories (_id) ON DELETE CASCADE,
    PRIMARY KEY (product_id, category_id)
);
CREATE INDEX product_categories_category_id_idx ON product_categories (category_id);

CREATE TABLE collections (
    _id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    key text NOT NULL UNIQUE,
    title text NOT NULL
);

CREATE TABLE collection_items (
    collection_id uuid NOT NULL REFERENCES collections (_id) ON DELETE CASCADE,
    product_id uuid NOT NULL REFERENCES products (_id) ON DELETE CASCADE,
    position integer NOT NULL,
    PRIMARY KEY (collection_id, product_id),
    UNIQUE (collection_id, position)
);

CREATE TABLE sales (
    _id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind sale_kind NOT NULL,
    code text UNIQUE,
    user_id uuid,
    discount_kind discount_kind NOT NULL,
    discount_value integer NOT NULL,
    min_purchase_cents integer,
    seller_id uuid REFERENCES sellers (_id) ON DELETE RESTRICT,
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    CHECK ((kind = 'code') = (code IS NOT NULL)),
    CHECK ((kind = 'personal') = (user_id IS NOT NULL)),
    CHECK (
        (discount_kind = 'percent' AND discount_value BETWEEN 1 AND 100)
        OR (discount_kind = 'amount_off' AND discount_value > 0)
    ),
    CHECK (ends_at > starts_at)
);
CREATE INDEX sales_kind_window_idx ON sales (kind, starts_at, ends_at);

CREATE TABLE sale_products (
    sale_id uuid NOT NULL REFERENCES sales (_id) ON DELETE CASCADE,
    product_id uuid NOT NULL REFERENCES products (_id) ON DELETE CASCADE,
    PRIMARY KEY (sale_id, product_id)
);
CREATE INDEX sale_products_product_id_idx ON sale_products (product_id);

-- +goose Down
DROP TABLE sale_products;
DROP TABLE sales;
DROP TABLE collection_items;
DROP TABLE collections;
DROP TABLE product_categories;
DROP TABLE products;
DROP TABLE regions;
DROP TABLE categories;
DROP TABLE sellers;
DROP TYPE discount_kind;
DROP TYPE sale_kind;
DROP TYPE platform;
DROP TYPE product_type;
