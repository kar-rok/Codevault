//go:build integration

package igdb

import (
	"bytes"
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/testdb"
)

const (
	eldenRingSlug   = "elden-ring-pc-steam-key-global"
	hollowKnight    = "hollow-knight-pc-steam-key-global"
	steamGiftCard10 = "steam-gift-card-10-eur-pc-steam-key-global"
)

// fixtureDoer answers like Twitch, IGDB and the image CDN. Names without a
// recording find nothing; coverStatus, when set, fails every cover download.
type fixtureDoer struct {
	t           *testing.T
	coverStatus int
}

func (d *fixtureDoer) Do(req *http.Request) (*http.Response, error) {
	switch req.URL.Host {
	case "id.twitch.tv":
		return respond(http.StatusOK, `{"access_token":"replay-token"}`), nil
	case "api.igdb.com":
		body := new(bytes.Buffer)
		_, _ = body.ReadFrom(req.Body)
		m := searchPattern.FindStringSubmatch(body.String())
		if m == nil {
			d.t.Errorf("no search in body %q", body)
			return respond(http.StatusBadRequest, ""), nil
		}
		name := strings.NewReplacer(`\"`, `"`, `\\`, `\`).Replace(m[1])
		data, err := os.ReadFile(filepath.Join("testdata", "games-"+fileSlug(name)+".json"))
		if err != nil {
			return respond(http.StatusOK, "[]"), nil
		}
		return respond(http.StatusOK, string(data)), nil
	case "images.igdb.com":
		if d.coverStatus != 0 {
			return respond(d.coverStatus, "mock error body"), nil
		}
		data, err := os.ReadFile(filepath.Join("testdata", "cover.webp"))
		if err != nil {
			d.t.Fatal(err)
		}
		return respond(http.StatusOK, string(data)), nil
	}
	d.t.Errorf("unexpected request to %s", req.URL)
	return respond(http.StatusNotFound, ""), nil
}

// fakeFinder serves games from a map; names it doesn't know find nothing.
type fakeFinder struct {
	mu       sync.Mutex
	games    map[string]*Game
	errs     map[string]error
	tokenErr error
	tokens   int
	searches []string
	// entered, when set, receives each searched name before the search answers.
	entered chan<- string
	release <-chan struct{}
}

func (f *fakeFinder) Token(context.Context) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.tokens++
	return f.tokenErr
}

func (f *fakeFinder) FindGame(_ context.Context, name string) (*Game, error) {
	f.mu.Lock()
	f.searches = append(f.searches, name)
	f.mu.Unlock()
	if f.entered != nil {
		f.entered <- name
		<-f.release
	}
	if err := f.errs[name]; err != nil {
		return nil, err
	}
	return f.games[name], nil
}

func (f *fakeFinder) searchCount(name string) (n int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, s := range f.searches {
		if s == name {
			n++
		}
	}
	return n
}

// recUploader records puts; err fails every put.
type recUploader struct {
	mu    sync.Mutex
	keys  []string
	types []string
	err   error
}

func (u *recUploader) Put(_ context.Context, key string, _ []byte, contentType string) error {
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.err != nil {
		return u.err
	}
	u.keys = append(u.keys, key)
	u.types = append(u.types, contentType)
	return nil
}

type productRow struct {
	ImageKey    *string
	Description string
	ReleaseDate *time.Time
	Publisher   *string
	Developers  []string
	Checked     bool
}

func readProduct(t *testing.T, pool *pgxpool.Pool, slug string) productRow {
	t.Helper()
	var r productRow
	err := pool.QueryRow(context.Background(), `SELECT image_key, description, release_date, publisher, developers,
		igdb_checked_at IS NOT NULL FROM products WHERE slug = $1`, slug).
		Scan(&r.ImageKey, &r.Description, &r.ReleaseDate, &r.Publisher, &r.Developers, &r.Checked)
	if err != nil {
		t.Fatalf("read %s: %v", slug, err)
	}
	return r
}

func uncheckedGames(t *testing.T, pool *pgxpool.Pool) []db.ListUncheckedGamesRow {
	t.Helper()
	rows, err := db.New(pool).ListUncheckedGames(context.Background(), gamesCategory)
	if err != nil {
		t.Fatal(err)
	}
	return rows
}

func seededPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	return testdb.Pool(t, testdb.Start(t))
}

func replayClient(doer Doer) *Client {
	return newClient(doer, "mock-client-id", "mock-client-secret", &fakeClock{now: time.Unix(0, 0)})
}

// captureLog sends the standard logger to a buffer for the test.
func captureLog(t *testing.T) *bytes.Buffer {
	t.Helper()
	var buf bytes.Buffer
	log.SetOutput(&buf)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	return &buf
}

func TestBackfillFillsMatchedGame(t *testing.T) {
	ctx := context.Background()
	pool := seededPool(t)
	games := len(uncheckedGames(t, pool))
	doer := &fixtureDoer{t: t}
	up := &recUploader{}

	res, err := Backfill(ctx, pool, replayClient(doer), doer, up)
	if err != nil {
		t.Fatal(err)
	}

	if res != (Result{Checked: games, Matched: 2, Unmatched: games - 2}) {
		t.Errorf("result = %+v, want %d checked, 2 matched", res, games)
	}
	got := readProduct(t, pool, eldenRingSlug)
	wantKey := "covers/" + eldenRingSlug + ".webp"
	if got.ImageKey == nil || *got.ImageKey != wantKey {
		t.Errorf("image_key = %v, want %s", got.ImageKey, wantKey)
	}
	if got.Description != "A mock summary: the Lands Between, \"quoted\" and it's fine.\nSecond line." {
		t.Errorf("description = %q", got.Description)
	}
	if got.ReleaseDate == nil || got.ReleaseDate.Format(time.DateOnly) != "2022-02-25" {
		t.Errorf("release_date = %v", got.ReleaseDate)
	}
	if got.Publisher == nil || *got.Publisher != "Mock Publishing" {
		t.Errorf("publisher = %v", got.Publisher)
	}
	if !slices.Equal(got.Developers, []string{"Mock Soft", "Mock Port Studio"}) {
		t.Errorf("developers = %v", got.Developers)
	}
	if !got.Checked {
		t.Error("not marked checked")
	}
	wantKeys := []string{wantKey, "covers/the-witcher-3-pc-steam-key-north-america.webp"}
	if !slices.Equal(up.keys, wantKeys) || !slices.Equal(up.types, []string{"image/webp", "image/webp"}) {
		t.Errorf("uploaded %v %v, want %v as image/webp", up.keys, up.types, wantKeys)
	}
}

func TestBackfillMarksUnmatched(t *testing.T) {
	ctx := context.Background()
	pool := seededPool(t)
	before := readProduct(t, pool, hollowKnight)

	if _, err := Backfill(ctx, pool, &fakeFinder{}, &fixtureDoer{t: t}, &recUploader{}); err != nil {
		t.Fatal(err)
	}

	after := readProduct(t, pool, hollowKnight)
	if !after.Checked {
		t.Error("unmatched game not marked checked")
	}
	after.Checked = before.Checked
	if !productsEqual(before, after) {
		t.Errorf("unmatched game changed: %+v → %+v", before, after)
	}
}

func TestBackfillQueriesEachNameOnce(t *testing.T) {
	ctx := context.Background()
	pool := seededPool(t)
	const twin = "elden-ring-mock-twin-pc-steam-key-europe"
	if _, err := pool.Exec(ctx, `INSERT INTO products (slug, name, type, platform)
		SELECT $1, name, type, platform FROM products WHERE slug = $2`, twin, eldenRingSlug); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO product_categories (product_id, category_id)
		SELECT p._id, c._id FROM products p, categories c WHERE p.slug = $1 AND c.slug = 'games'`, twin); err != nil {
		t.Fatal(err)
	}
	finder := &fakeFinder{games: map[string]*Game{"Elden Ring": {CoverImageID: "comockelden", Summary: "Mock."}}}
	up := &recUploader{}

	if _, err := Backfill(ctx, pool, finder, &fixtureDoer{t: t}, up); err != nil {
		t.Fatal(err)
	}

	if n := finder.searchCount("Elden Ring"); n != 1 {
		t.Errorf("Elden Ring searched %d times, want once", n)
	}
	for _, slug := range []string{eldenRingSlug, twin} {
		if got := readProduct(t, pool, slug); got.ImageKey == nil || *got.ImageKey != "covers/"+slug+".webp" || got.Description != "Mock." {
			t.Errorf("%s = %+v", slug, got)
		}
	}
	if len(up.keys) != 2 {
		t.Errorf("uploads = %v, want one per product", up.keys)
	}
}

func TestBackfillSkipsChecked(t *testing.T) {
	ctx := context.Background()
	pool := seededPool(t)
	if _, err := Backfill(ctx, pool, &fakeFinder{}, &fixtureDoer{t: t}, &recUploader{}); err != nil {
		t.Fatal(err)
	}
	second := &fakeFinder{}

	res, err := Backfill(ctx, pool, second, &fixtureDoer{t: t}, &recUploader{})
	if err != nil {
		t.Fatal(err)
	}

	if res != (Result{}) {
		t.Errorf("second run = %+v, want nothing checked", res)
	}
	if second.tokens != 0 || len(second.searches) != 0 {
		t.Errorf("second run asked Twitch %d times and IGDB %v", second.tokens, second.searches)
	}
}

func TestBackfillSkipsNonGames(t *testing.T) {
	ctx := context.Background()
	pool := seededPool(t)
	before := readProduct(t, pool, steamGiftCard10)
	finder := &fakeFinder{games: map[string]*Game{"Steam Gift Card 10 EUR": {Summary: "Should never be stored."}}}

	if _, err := Backfill(ctx, pool, finder, &fixtureDoer{t: t}, &recUploader{}); err != nil {
		t.Fatal(err)
	}

	if after := readProduct(t, pool, steamGiftCard10); !productsEqual(before, after) || after.Checked {
		t.Errorf("gift card changed: %+v → %+v", before, after)
	}
	if n := finder.searchCount("Steam Gift Card 10 EUR"); n != 0 {
		t.Errorf("gift card searched %d times", n)
	}
}

func TestBackfillSingleRunner(t *testing.T) {
	ctx := context.Background()
	pool := seededPool(t)

	t.Run("lock held elsewhere", func(t *testing.T) {
		conn, err := pool.Acquire(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer conn.Release()
		if _, err := conn.Exec(ctx, `SELECT pg_advisory_lock($1)`, backfillLockKey); err != nil {
			t.Fatal(err)
		}
		defer func() { _, _ = conn.Exec(ctx, `SELECT pg_advisory_unlock($1)`, backfillLockKey) }()
		finder := &fakeFinder{}

		res, err := Backfill(ctx, pool, finder, &fixtureDoer{t: t}, &recUploader{})

		if err != nil || res != (Result{Skipped: true}) {
			t.Errorf("Backfill = %+v, %v; want skipped, nil", res, err)
		}
		if finder.tokens != 0 || len(finder.searches) != 0 {
			t.Error("a skipped run talked to IGDB")
		}
	})

	t.Run("two runs at once", func(t *testing.T) {
		entered := make(chan string, 1)
		release := make(chan struct{})
		first := &fakeFinder{entered: entered, release: release}
		done := make(chan error, 1)
		go func() {
			_, err := Backfill(ctx, pool, first, &fixtureDoer{t: t}, &recUploader{})
			done <- err
		}()
		<-entered // the first run holds the lock and is mid-search
		second := &fakeFinder{}

		res, err := Backfill(ctx, pool, second, &fixtureDoer{t: t}, &recUploader{})

		if err != nil || res != (Result{Skipped: true}) {
			t.Errorf("second Backfill = %+v, %v; want skipped, nil", res, err)
		}
		if second.tokens != 0 || len(second.searches) != 0 {
			t.Error("the second run talked to IGDB")
		}
		close(release)
		go func() {
			for range entered {
			}
		}()
		if err := <-done; err != nil {
			t.Errorf("first run: %v", err)
		}
		close(entered)
		if left := uncheckedGames(t, pool); len(left) != 0 {
			t.Errorf("%d games left unchecked after the first run", len(left))
		}
	})
}

func TestBackfillStopsOnTransientError(t *testing.T) {
	ctx := context.Background()

	t.Run("search fails", func(t *testing.T) {
		pool := seededPool(t)
		games := uncheckedGames(t, pool)
		failing := games[5]
		logs := captureLog(t)
		finder := &fakeFinder{errs: map[string]error{failing.Name: &StatusError{Code: http.StatusServiceUnavailable}}}

		res, err := Backfill(ctx, pool, finder, &fixtureDoer{t: t}, &recUploader{})

		if err == nil {
			t.Fatal("want the error back")
		}
		if res.Checked != 5 {
			t.Errorf("result = %+v, want the 5 games before the failure checked", res)
		}
		for i, g := range games {
			if checked := readProduct(t, pool, g.Slug).Checked; checked != (i < 5) {
				t.Errorf("%s checked = %v", g.Slug, checked)
			}
		}
		if !strings.Contains(logs.String(), failing.Slug) || !strings.Contains(logs.String(), "status 503") {
			t.Errorf("log lacks the slug and class:\n%s", logs)
		}
	})

	t.Run("upload fails", func(t *testing.T) {
		pool := seededPool(t)
		logs := captureLog(t)
		finder := &fakeFinder{games: map[string]*Game{"Elden Ring": {CoverImageID: "comockelden", Summary: "Mock."}}}
		up := &recUploader{err: errors.New("mock upload failure: secret-access-key-mock in response")}

		_, err := Backfill(ctx, pool, finder, &fixtureDoer{t: t}, up)

		if err == nil {
			t.Fatal("want the error back")
		}
		if got := readProduct(t, pool, eldenRingSlug); got.Checked || got.ImageKey != nil || got.Description == "Mock." {
			t.Errorf("product written without its cover: %+v", got)
		}
		if strings.Contains(logs.String(), "secret-access-key-mock") || strings.Contains(err.Error(), "secret-access-key-mock") {
			t.Errorf("upload error text leaked:\nlog: %s\nerr: %v", logs, err)
		}
	})

	t.Run("cover server fails", func(t *testing.T) {
		pool := seededPool(t)
		finder := &fakeFinder{games: map[string]*Game{"Elden Ring": {CoverImageID: "comockelden", Summary: "Mock."}}}

		_, err := Backfill(ctx, pool, finder, &fixtureDoer{t: t, coverStatus: http.StatusBadGateway}, &recUploader{})

		if err == nil {
			t.Fatal("want the error back")
		}
		if readProduct(t, pool, eldenRingSlug).Checked {
			t.Error("product checked after a failed cover download")
		}
	})

	t.Run("token fails", func(t *testing.T) {
		pool := seededPool(t)
		finder := &fakeFinder{tokenErr: &StatusError{Code: http.StatusUnauthorized}}

		res, err := Backfill(ctx, pool, finder, &fixtureDoer{t: t}, &recUploader{})

		if err == nil || res.Checked != 0 || len(finder.searches) != 0 {
			t.Errorf("Backfill = %+v, %v after %v searches; want an error before any search", res, err, finder.searches)
		}
		if n := len(uncheckedGames(t, pool)); n == 0 {
			t.Error("games checked without a token")
		}
	})
}

// A cover IGDB itself doesn't have (4xx, or not a WebP) won't appear on a
// retry, so the game keeps its text and stays without a cover.
func TestBackfillStoresMatchWhenTheCoverIsGone(t *testing.T) {
	ctx := context.Background()
	pool := seededPool(t)
	finder := &fakeFinder{games: map[string]*Game{"Elden Ring": {CoverImageID: "comockelden", Summary: "Mock."}}}
	up := &recUploader{}

	res, err := Backfill(ctx, pool, finder, &fixtureDoer{t: t, coverStatus: http.StatusNotFound}, up)
	if err != nil {
		t.Fatal(err)
	}

	got := readProduct(t, pool, eldenRingSlug)
	if !got.Checked || got.ImageKey != nil || got.Description != "Mock." {
		t.Errorf("product = %+v, want checked text without a cover", got)
	}
	if len(up.keys) != 0 || res.Matched != 1 {
		t.Errorf("uploads %v, result %+v", up.keys, res)
	}
}

func TestBackfillStoresTextVerbatim(t *testing.T) {
	ctx := context.Background()
	pool := seededPool(t)
	hostile := "x'; DROP TABLE products;--\n<script>alert(1)</script> $$ \\' \"quoted\""
	var before int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM products`).Scan(&before); err != nil {
		t.Fatal(err)
	}
	finder := &fakeFinder{games: map[string]*Game{"Elden Ring": {
		Summary: hostile, Publisher: hostile, Developers: []string{hostile, "Mock Soft"},
		FirstRelease: time.Date(2022, 2, 25, 0, 0, 0, 0, time.UTC),
	}}}

	if _, err := Backfill(ctx, pool, finder, &fixtureDoer{t: t}, &recUploader{}); err != nil {
		t.Fatal(err)
	}

	got := readProduct(t, pool, eldenRingSlug)
	if got.Description != hostile || got.Publisher == nil || *got.Publisher != hostile ||
		!slices.Equal(got.Developers, []string{hostile, "Mock Soft"}) {
		t.Errorf("stored %+v", got)
	}
	var after int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM products`).Scan(&after); err != nil {
		t.Fatal(err)
	}
	if after != before {
		t.Errorf("products = %d, want %d", after, before)
	}
}

func productsEqual(a, b productRow) bool {
	eqStr := func(x, y *string) bool { return (x == nil) == (y == nil) && (x == nil || *x == *y) }
	eqTime := func(x, y *time.Time) bool { return (x == nil) == (y == nil) && (x == nil || x.Equal(*y)) }
	return eqStr(a.ImageKey, b.ImageKey) && a.Description == b.Description && eqTime(a.ReleaseDate, b.ReleaseDate) &&
		eqStr(a.Publisher, b.Publisher) && slices.Equal(a.Developers, b.Developers) && a.Checked == b.Checked
}
