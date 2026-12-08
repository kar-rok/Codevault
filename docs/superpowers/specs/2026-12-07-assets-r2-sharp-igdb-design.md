# Assets: R2 + sharp + IGDB — design (stream A of #38)

Stream A of the unit in issue #38. Streams: A assets, B account panel,
C Stripe + checkout, D UX pass (last, on the merged branch). Each stream has
its own spec; all land on `feat/ISSUE-38` and ship as one PR.

Background: `docs/research/integrations-and-deployment.md` (order, hosting,
"Parked: R2 + sharp shape").

## Intent

The catalog shows real game art and data instead of placeholders, and a
signed-in user can set an avatar. Today:

- no page renders a product image: every thumbnail is the gamepad icon
  (`frontend/src/components/cart/LineThumb.tsx`);
- all 50 seeded products point at `/placeholder/products/….png` files that
  don't exist (`frontend/public` is empty); 8 brand categories point at
  equally missing `/placeholder/brands/*.png` files, which feed the
  image-only landing brand strip (`BrandTile`);
- descriptions, publishers and release dates in the seed are invented.

## Goals

- **Covers:**
  - a one-off import pulls each game's cover, summary, release date,
    publisher and developers from IGDB;
  - each cover is saved once as WebP in R2;
  - product cards, the product page, the cart, the mini-cart and search
    results show the cover.
- **Avatars (decided by the engineer, option B):**
  - a signed-in user uploads an avatar;
  - sharp turns it into a 256 × 256 WebP with all metadata stripped;
  - it is stored in R2 and set as the Better Auth user `image`;
  - stream B's account panel places the "change avatar" control; this stream provides the upload action and the avatar display.
- **No keys yet:**
  - everything works in dev with MinIO standing in for R2;
  - the IGDB import is built and tested against recorded IGDB responses;
  - the engineer runs it for real once Twitch credentials exist.

## Non-goals

- Runtime IGDB calls. IGDB fills the seed once; there is no CMS.
- Several sizes per image, or sharp in the cover import. IGDB already serves WebP in fixed sizes.
- Art for gift cards and e-money, which IGDB doesn't have. They keep the icon fallback.
- Banners and other uploads. Avatars are the only upload.
- Vercel image optimisation.

## Anti-goals

- An unprocessed upload (with EXIF or GPS data) ever reaching the bucket.
- R2 or IGDB secrets in the repo, the logs or the seed.
- The backend server handling image bytes or holding R2 keys. (The one-off
  `igdb-import` CLI, run by the engineer on their machine, may hold them.)
- The shared demo account changing its avatar.
- An upload that isn't an image (SVG, HTML, a polyglot) ending up served from the asset domain.

## Approaches

Where the avatar is processed:

1. **Picked: the Next.js server.**
   - Flow: a server action receives the file, sharp processes it, the server uploads it to R2, then calls Better Auth `updateUser({ image })`.
   - Why: sharp is a Node library and runs on Vercel; the backend stays a database service.
   - Cost: R2 keys live on Vercel.
2. **Rejected: the Go backend.**
   - Go can't run sharp; it would need libvips through cgo or Go's image code.
   - It makes the container heavier and puts image bytes on gRPC.
3. **Rejected: a signed URL from the browser straight to R2, processed afterwards.**
   - The raw file, with its EXIF data, sits in the bucket until processed.
   - There is nowhere to run the processing job.

## Decided by the engineer

- Scope option B: covers plus avatar upload.
- Approach 1 above.
- **Schema (signed off):** `products.image_url` and `categories.image_url` become `image_key` (text, nullable).
  - The value is an object key such as `covers/elden-ring.webp`, not a URL.
  - `users.image` stays a full URL, because Better Auth reads it.
- Dev uses MinIO; prod uses R2.
- **Brand strip: text tiles.**
  - The 8 brand categories' placeholder values become NULL.
  - The brand query no longer filters on the image (it selects the brand categories by slug list or parent instead). `BrandView.imageKey` becomes `string | null`.
  - `BrandTile` shows the brand name on a themed tile when there is no key, and the image when there is one. A logo can be added later by setting `image_key`, with no code change.

## My calls

- **Migration 0007** renames the two columns.
  - The seed sets the 50 placeholder values to NULL.
  - Re-run `make sqlc`.
  - Proto: `image_url` becomes `image_key` in the catalog messages, with the old field number reserved and a new number assigned. `buf breaking` is expected to flag it; it ships alongside the frontend, as in #36.
- **Asset URLs:**
  - the frontend builds them as `ASSET_BASE_URL + "/" + key` in one helper in `src/lib/assets/`;
  - `ASSET_BASE_URL` is required in production (same check style as `auth-env.ts`);
  - in dev it defaults to the MinIO public bucket URL;
  - a null key gives the icon fallback.
- **Rendering:**
  - `next/image` with `unoptimized`, explicit width and height, and `alt` set to the product name (empty `alt` where the name is right next to it);
  - `LineThumb` takes an optional image and falls back to the icon.
- **Storage client:**
  - `@aws-sdk/client-s3` in the frontend (`src/lib/assets/storage.ts`, server-only);
  - env vars: `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`;
  - MinIO in dev uses the same variables with its own defaults.
- **Dev MinIO:**
  - a `minio` service in `docker-compose.yml`, on its own ports, not 5432 or 6379;
  - a one-shot `minio-init` creates the bucket and sets it to public-read;
  - the Makefile gets an `assets-up` target.
- **Avatar upload:**
  - a server action `uploadAvatar(formData)` in `src/lib/assets/avatar.ts`;
  - signed-in only; it refuses the demo account (`isDemoEmail`) on top of the existing `/update-user` guard;
  - it refuses files over 4 MB, a limit enforced before sharp reads the file;
  - sharp decodes the file and accepts only JPEG, PNG, WebP and AVIF by detected format, never the declared type; SVG and anything else are refused;
  - output: 256 × 256 cover-crop WebP, quality 80, no metadata (sharp's default; never call `withMetadata`);
  - pixel limit: sharp's `limitInputPixels` at 40 MP;
  - `serverActions.bodySizeLimit` in `next.config.ts` rises to `"5mb"`
    (Next's default is 1 MB; Vercel's cap is about 4.5 MB), so the 4 MB check
    in the action is the one users hit;
  - key: `avatars/<userId>/<random 16-byte hex>.webp`, `Cache-Control: public, max-age=31536000, immutable`, `Content-Type: image/webp`;
  - after `updateUser` succeeds, it deletes the previous avatar object if it was ours (under `avatars/<userId>/`); a failed delete is logged, not shown to the user.
- **Avatar display:** a small `Avatar` primitive in `src/components/ui/` showing the image or the user's initial; it goes in the account menu in the header.
- **IGDB import (`backend/cmd/igdb-import`):**
  - reads `TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET` and gets an app token;
  - targets: every product in the `games` category, read from the dev
    database (`DATABASE_URL`, seeded first), including games on
    `platform = 'other'` such as Minecraft; gift cards and top-ups are not
    in that category, so they are never searched. An explicit `-skip`
    flag (comma-separated slugs) covers bad matches;
  - for each target, it searches IGDB by product name;
  - it pulls `cover.image_id`, `summary`, `first_release_date` and `involved_companies` (publisher and developer flags);
  - it downloads `https://images.igdb.com/igdb/image/upload/t_cover_big/<image_id>.webp` (`t_cover_big_2x` for retina is not needed: one size);
  - it uploads the cover to `covers/<slug>.webp` with the immutable cache
    header, through `aws-sdk-go-v2/service/s3` and the same `R2_*` env
    vars as the frontend; integration tests run against the dev MinIO;
  - it rewrites a marked block in `backend/db/seed/seed.sql` (`-- BEGIN igdb` … `-- END igdb`) with `UPDATE products SET … WHERE slug = …` statements, so the hand-written rest of the seed is untouched;
  - a product with no IGDB match keeps its seed data, and its name is printed in a summary;
  - it respects IGDB's 4 requests a second;
  - the HTTP client goes through an interface, so tests replay recorded responses from `backend/cmd/igdb-import/testdata/`;
  - flags: `-dry-run` prints the block without uploading; `-seed <path>`.
  - Strings written into SQL are escaped through one quoting helper; an SQLi test feeds IGDB text containing `'; DROP TABLE products;--` and checks the block stays one statement per product.
- **Deploy:** cached catalog rows in Redis carry the old field, so the
  catalog cache key prefix moves from `catalog:v3:` to `catalog:v4:`, so
  old rows are never read and expire on their own (no manual flush).
- **Docs:** `docs/deploy.md` gets the new env vars, the R2 bucket setup (custom domain, public access via that domain only) and how to run the import.

## Left to the builder

- The exact component changes for each place that shows a cover.
- The IGDB search query shape and how to pick among several matches (exact name first, then the earliest game).
- The MinIO image tag and ports.
- Test structure, including SQLi tests for the new inputs: the upload form field and the IGDB text going into the seed.
