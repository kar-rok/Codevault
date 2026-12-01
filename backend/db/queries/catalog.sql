-- name: GetCategoryBySlug :one
SELECT _id, slug, title FROM categories WHERE slug = $1;

-- name: ListCategoryProducts :many
-- Products with at least one offer; offer arrays are parallel (seller, price).
SELECT p._id, p.slug, p.name, p.type, p.platform, p.image_url, p.supported_countries,
       array_agg(o.seller_id ORDER BY o.price_cents, o.seller_id)::uuid[] AS offer_seller_ids,
       array_agg(o.price_cents ORDER BY o.price_cents, o.seller_id)::int[] AS offer_prices
FROM products p
JOIN product_categories pc ON pc.product_id = p._id
JOIN offers o ON o.product_id = p._id
WHERE pc.category_id = $1
GROUP BY p._id
ORDER BY p.name COLLATE "C", p.slug;

-- name: ListAllProducts :many
-- Every product with at least one offer; same shape as ListCategoryProducts.
SELECT p._id, p.slug, p.name, p.type, p.platform, p.image_url, p.supported_countries, p.keywords,
       array_agg(o.seller_id ORDER BY o.price_cents, o.seller_id)::uuid[] AS offer_seller_ids,
       array_agg(o.price_cents ORDER BY o.price_cents, o.seller_id)::int[] AS offer_prices
FROM products p
JOIN offers o ON o.product_id = p._id
GROUP BY p._id
ORDER BY p.name COLLATE "C", p.slug;

-- name: ListCollectionProducts :many
SELECT c.key AS collection_key, c.title AS collection_title, ci.position,
       p._id, p.slug, p.name, p.type, p.platform, p.image_url, p.supported_countries,
       array_agg(o.seller_id ORDER BY o.price_cents, o.seller_id)::uuid[] AS offer_seller_ids,
       array_agg(o.price_cents ORDER BY o.price_cents, o.seller_id)::int[] AS offer_prices
FROM collection_items ci
JOIN collections c ON c._id = ci.collection_id
JOIN products p ON p._id = ci.product_id
JOIN offers o ON o.product_id = p._id
GROUP BY c._id, ci.position, p._id
ORDER BY c.key, ci.position;

-- name: ListBrands :many
SELECT slug, title, image_url::text AS image_url FROM categories
WHERE image_url IS NOT NULL
ORDER BY title COLLATE "C", slug;

-- name: ListUpcomingGlobalSales :many
-- Global sales not yet ended; the caller filters by starts_at so cached rows stay correct.
SELECT s._id, s.seller_id, s.discount_kind, s.discount_value, s.starts_at, s.ends_at,
       COALESCE(array_agg(sp.product_id) FILTER (WHERE sp.product_id IS NOT NULL), '{}')::uuid[] AS product_ids
FROM sales s
LEFT JOIN sale_products sp ON sp.sale_id = s._id
WHERE s.kind = 'global' AND s.ends_at > sqlc.arg(now)::timestamptz
GROUP BY s._id;

-- name: ListRegions :many
SELECT key, name, countries FROM regions ORDER BY key;

-- name: CountAllTables :one
SELECT (SELECT count(*) FROM sellers) AS sellers,
       (SELECT count(*) FROM categories) AS categories,
       (SELECT count(*) FROM regions) AS regions,
       (SELECT count(*) FROM products) AS products,
       (SELECT count(*) FROM offers) AS offers,
       (SELECT count(*) FROM product_categories) AS product_categories,
       (SELECT count(*) FROM collections) AS collections,
       (SELECT count(*) FROM collection_items) AS collection_items,
       (SELECT count(*) FROM sales) AS sales,
       (SELECT count(*) FROM sale_products) AS sale_products;

-- name: GetProductBySlug :one
SELECT _id, slug, name, type, platform, image_url, supported_countries,
       description, languages, release_date, publisher, developers, min_specs
FROM products WHERE slug = $1;

-- name: ListProductOffers :many
SELECT o.seller_id, o.price_cents, s.name AS seller_name, s.rating::float8 AS seller_rating,
       s.verified, s.refund_count, s.purchase_count
FROM offers o
JOIN sellers s ON s._id = o.seller_id
WHERE o.product_id = $1
ORDER BY o.price_cents, s.name;
