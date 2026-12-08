-- name: GetCategoryBySlug :one
SELECT _id, slug, title FROM categories WHERE slug = $1;

-- name: ListCategoryProducts :many
-- Products with at least one offer; offer arrays are parallel (vendor, price).
SELECT p._id, p.slug, p.name, p.type, p.platform, p.image_key, p.supported_countries,
       array_agg(o.vendor_id ORDER BY o.price_cents, o.vendor_id)::uuid[] AS offer_vendor_ids,
       array_agg(o.price_cents ORDER BY o.price_cents, o.vendor_id)::int[] AS offer_prices
FROM products p
JOIN product_categories pc ON pc.product_id = p._id
JOIN offers o ON o.product_id = p._id
WHERE pc.category_id = $1
GROUP BY p._id
ORDER BY p.name COLLATE "C", p.slug;

-- name: ListAllProducts :many
-- Every product with at least one offer; same shape as ListCategoryProducts,
-- plus whether any offer has a free key (available, or held by an expired hold).
SELECT p._id, p.slug, p.name, p.type, p.platform, p.image_key, p.supported_countries, p.keywords,
       EXISTS (
           SELECT 1 FROM offers fo
           JOIN key_stock ks ON ks.offer_id = fo._id
           LEFT JOIN holds h ON h._id = ks.hold_id
           WHERE fo.product_id = p._id
             AND (ks.state = 'available' OR (ks.state = 'reserved' AND h.expires_at <= sqlc.arg(now)::timestamptz))
       ) AS in_stock,
       array_agg(o.vendor_id ORDER BY o.price_cents, o.vendor_id)::uuid[] AS offer_vendor_ids,
       array_agg(o.price_cents ORDER BY o.price_cents, o.vendor_id)::int[] AS offer_prices
FROM products p
JOIN offers o ON o.product_id = p._id
GROUP BY p._id
ORDER BY p.name COLLATE "C", p.slug;

-- name: ListCollectionProducts :many
SELECT c.key AS collection_key, c.title AS collection_title, ci.position,
       p._id, p.slug, p.name, p.type, p.platform, p.image_key, p.supported_countries,
       array_agg(o.vendor_id ORDER BY o.price_cents, o.vendor_id)::uuid[] AS offer_vendor_ids,
       array_agg(o.price_cents ORDER BY o.price_cents, o.vendor_id)::int[] AS offer_prices
FROM collection_items ci
JOIN collections c ON c._id = ci.collection_id
JOIN products p ON p._id = ci.product_id
JOIN offers o ON o.product_id = p._id
GROUP BY c._id, ci.position, p._id
ORDER BY c.key, ci.position;

-- name: ListBrands :many
-- Every listed brand category; a missing image key comes back as ''.
SELECT slug, title, COALESCE(image_key, '')::text AS image_key FROM categories
WHERE slug = ANY(sqlc.arg(slugs)::text[])
ORDER BY title COLLATE "C", slug;

-- name: ListUncheckedGames :many
-- Products in a category, offers or not, that IGDB has not been asked about yet.
SELECT p.slug, p.name FROM products p
JOIN product_categories pc ON pc.product_id = p._id
JOIN categories c ON c._id = pc.category_id
WHERE c.slug = $1 AND p.igdb_checked_at IS NULL
ORDER BY p.name COLLATE "C", p.slug;

-- name: SetProductIGDB :execrows
-- A NULL argument keeps the product's current value.
UPDATE products SET
    image_key = COALESCE(sqlc.narg(image_key), image_key),
    description = COALESCE(sqlc.narg(description), description),
    release_date = COALESCE(sqlc.narg(release_date), release_date),
    publisher = COALESCE(sqlc.narg(publisher), publisher),
    developers = COALESCE(sqlc.narg(developers)::text[], developers),
    igdb_checked_at = now()
WHERE slug = sqlc.arg(slug);

-- name: MarkProductIGDBChecked :execrows
UPDATE products SET igdb_checked_at = now() WHERE slug = $1;

-- name: ListUpcomingGlobalSales :many
-- Global sales not yet ended; the caller filters by starts_at so cached rows stay correct.
SELECT s._id, s.vendor_id, s.discount_kind, s.discount_value, s.starts_at, s.ends_at,
       COALESCE(array_agg(sp.product_id) FILTER (WHERE sp.product_id IS NOT NULL), '{}')::uuid[] AS product_ids
FROM sales s
LEFT JOIN sale_products sp ON sp.sale_id = s._id
WHERE s.kind = 'global' AND s.ends_at > sqlc.arg(now)::timestamptz
GROUP BY s._id;

-- name: ListRegions :many
SELECT key, name, countries FROM regions ORDER BY key;

-- name: CountAllTables :one
SELECT (SELECT count(*) FROM vendors) AS vendors,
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
SELECT _id, slug, name, type, platform, image_key, supported_countries,
       description, languages, release_date, publisher, developers, min_specs
FROM products WHERE slug = $1;

-- name: ListProductOffers :many
SELECT o._id AS offer_id, o.vendor_id, o.price_cents, v.name AS vendor_name, v.rating::float8 AS vendor_rating,
       v.verified, v.refund_count, v.purchase_count
FROM offers o
JOIN vendors v ON v._id = o.vendor_id
WHERE o.product_id = $1
ORDER BY o.price_cents, v.name;
