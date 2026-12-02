-- +goose Up
ALTER TABLE sellers RENAME TO vendors;
ALTER TABLE vendors RENAME CONSTRAINT sellers_pkey TO vendors_pkey;
ALTER TABLE vendors RENAME CONSTRAINT sellers_name_key TO vendors_name_key;

ALTER TABLE offers RENAME COLUMN seller_id TO vendor_id;
ALTER TABLE offers RENAME CONSTRAINT offers_seller_id_fkey TO offers_vendor_id_fkey;
ALTER TABLE offers RENAME CONSTRAINT offers_product_id_seller_id_key TO offers_product_id_vendor_id_key;
ALTER INDEX offers_seller_id_idx RENAME TO offers_vendor_id_idx;

ALTER TABLE sales RENAME COLUMN seller_id TO vendor_id;
ALTER TABLE sales RENAME CONSTRAINT sales_seller_id_fkey TO sales_vendor_id_fkey;

CREATE TABLE holds (
    _id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    public_id text NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE key_stock (
    _id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    offer_id uuid NOT NULL REFERENCES offers (_id) ON DELETE RESTRICT,
    code text NOT NULL,
    state text NOT NULL DEFAULT 'available' CHECK (state IN ('available', 'reserved', 'sold')),
    hold_id uuid REFERENCES holds (_id) ON DELETE SET NULL,
    added_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (offer_id, code)
);
CREATE INDEX key_stock_offer_id_free_idx ON key_stock (offer_id) WHERE state <> 'sold';
CREATE INDEX key_stock_hold_id_idx ON key_stock (hold_id);

CREATE TABLE orders (
    _id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    public_id text NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    buyer_email text NOT NULL,
    account text,
    access_token_hash bytea NOT NULL UNIQUE,
    method text NOT NULL,
    subtotal_cents integer NOT NULL CHECK (subtotal_cents >= 0),
    fee_cents integer NOT NULL CHECK (fee_cents >= 0),
    total_cents integer NOT NULL CHECK (total_cents >= 0),
    status text NOT NULL DEFAULT 'incomplete' CHECK (status IN ('incomplete', 'fulfilled', 'declined')),
    hold_id uuid REFERENCES holds (_id) ON DELETE SET NULL
);
CREATE INDEX orders_account_created_at_idx ON orders (account, created_at DESC);
CREATE INDEX orders_hold_id_idx ON orders (hold_id);

CREATE TABLE order_items (
    _id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES orders (_id) ON DELETE CASCADE,
    offer_id uuid NOT NULL REFERENCES offers (_id) ON DELETE RESTRICT,
    qty integer NOT NULL CHECK (qty > 0),
    unit_cents integer NOT NULL CHECK (unit_cents >= 0)
);
CREATE INDEX order_items_order_id_idx ON order_items (order_id);

CREATE TABLE keys (
    _id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    public_id text NOT NULL UNIQUE,
    order_item_id uuid NOT NULL REFERENCES order_items (_id) ON DELETE CASCADE,
    stock_id uuid NOT NULL REFERENCES key_stock (_id) ON DELETE RESTRICT,
    state text NOT NULL DEFAULT 'unrevealed' CHECK (state IN ('unrevealed', 'revealed', 'refunded')),
    revealed_at timestamptz,
    refunded_at timestamptz
);
-- Returned stock goes back on sale; the refunded key row stays as the record.
CREATE UNIQUE INDEX keys_stock_id_live_key ON keys (stock_id) WHERE state <> 'refunded';
CREATE INDEX keys_order_item_id_idx ON keys (order_item_id);

-- +goose Down
DROP TABLE keys;
DROP TABLE order_items;
DROP TABLE orders;
DROP TABLE key_stock;
DROP TABLE holds;

ALTER TABLE sales RENAME CONSTRAINT sales_vendor_id_fkey TO sales_seller_id_fkey;
ALTER TABLE sales RENAME COLUMN vendor_id TO seller_id;

ALTER INDEX offers_vendor_id_idx RENAME TO offers_seller_id_idx;
ALTER TABLE offers RENAME CONSTRAINT offers_product_id_vendor_id_key TO offers_product_id_seller_id_key;
ALTER TABLE offers RENAME CONSTRAINT offers_vendor_id_fkey TO offers_seller_id_fkey;
ALTER TABLE offers RENAME COLUMN vendor_id TO seller_id;

ALTER TABLE vendors RENAME CONSTRAINT vendors_name_key TO sellers_name_key;
ALTER TABLE vendors RENAME CONSTRAINT vendors_pkey TO sellers_pkey;
ALTER TABLE vendors RENAME TO sellers;
