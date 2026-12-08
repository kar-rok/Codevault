package igdb

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Trol/Codevault/backend/internal/db"
)

const (
	// gamesCategory holds every product worth searching for; gift cards and top-ups are not in it.
	gamesCategory = "games"
	// backfillLockKey lets one replica backfill at a time; bootstrap's key is different.
	backfillLockKey int64 = 0x43562d49474442 // "CV-IGDB"
)

// Result counts what one Backfill run did.
type Result struct {
	// Skipped is set when another replica holds the backfill lock.
	Skipped bool
	// Checked is Matched + Unmatched: the games marked checked this run.
	Checked, Matched, Unmatched int
}

// StopError ends a run early. Its text carries the product slug and an error
// class only, never keys, tokens or response bodies, so it is safe to log.
type StopError struct {
	Slug  string
	Class string
	err   error
}

func (e *StopError) Error() string {
	if e.Slug == "" {
		return e.Class
	}
	return e.Slug + ": " + e.Class
}

func (e *StopError) Unwrap() error { return e.err }

func stopAt(slug, stage string, err error) *StopError {
	return &StopError{Slug: slug, Class: stage + ": " + errorClass(err), err: err}
}

// Backfill fills IGDB data into every game not checked yet. A transient
// failure stops the run and leaves the failing game and the rest unchecked
// for the next start. Only one replica runs it at a time; the others skip.
func Backfill(ctx context.Context, pool *pgxpool.Pool, finder Finder, doer Doer, up Uploader) (Result, error) {
	conn, err := pool.Acquire(ctx)
	if err != nil {
		return Result{}, stopAt("", "db", err)
	}
	defer conn.Release()
	locked, err := tryLock(ctx, conn)
	if err != nil {
		return Result{}, stopAt("", "db", err)
	}
	if !locked {
		log.Print("igdb backfill: skipped, another replica is running it")
		return Result{Skipped: true}, nil
	}
	defer unlock(ctx, conn)

	b := backfiller{q: db.New(pool), finder: finder, doer: doer, up: up, games: map[string]*Game{}}
	res, err := b.run(ctx)
	logSummary(res, err)
	return res, err
}

func tryLock(ctx context.Context, conn *pgxpool.Conn) (bool, error) {
	var locked bool
	err := conn.QueryRow(ctx, "SELECT pg_try_advisory_lock($1)", backfillLockKey).Scan(&locked)
	return locked, err
}

// unlock releases the session lock; if that fails, closing the connection does.
func unlock(ctx context.Context, conn *pgxpool.Conn) {
	ctx = context.WithoutCancel(ctx)
	if _, err := conn.Exec(ctx, "SELECT pg_advisory_unlock($1)", backfillLockKey); err != nil {
		_ = conn.Conn().Close(ctx)
	}
}

func logSummary(res Result, err error) {
	counts := fmt.Sprintf("checked %d, matched %d, unmatched %d", res.Checked, res.Matched, res.Unmatched)
	if err != nil {
		log.Printf("igdb backfill: stopped at %v; %s", err, counts)
		return
	}
	log.Printf("igdb backfill: %s", counts)
}

type backfiller struct {
	q      *db.Queries
	finder Finder
	doer   Doer
	up     Uploader
	// games caches this run's answers by name; nil means no match.
	games map[string]*Game
}

func (b *backfiller) run(ctx context.Context) (Result, error) {
	var res Result
	targets, err := b.q.ListUncheckedGames(ctx, gamesCategory)
	if err != nil {
		return res, stopAt("", "db", err)
	}
	if len(targets) == 0 {
		return res, nil
	}
	if err := b.finder.Token(ctx); err != nil {
		return res, stopAt("", "token", err)
	}
	for _, t := range targets {
		matched, err := b.fill(ctx, t.Slug, t.Name)
		if err != nil {
			return res, err
		}
		res.Checked++
		if matched {
			res.Matched++
		} else {
			res.Unmatched++
		}
	}
	return res, nil
}

// fill checks one product: a match is written with its cover, no match is only marked.
func (b *backfiller) fill(ctx context.Context, slug, name string) (matched bool, err error) {
	game, err := b.find(ctx, name)
	if err != nil {
		return false, stopAt(slug, "search", err)
	}
	if game == nil {
		if _, err := b.q.MarkProductIGDBChecked(ctx, slug); err != nil {
			return false, stopAt(slug, "db", err)
		}
		return false, nil
	}
	imageKey, err := b.storeCover(ctx, slug, game.CoverImageID)
	if err != nil {
		return false, err
	}
	if _, err := b.q.SetProductIGDB(ctx, productIGDB(slug, imageKey, game)); err != nil {
		return false, stopAt(slug, "db", err)
	}
	return true, nil
}

func (b *backfiller) find(ctx context.Context, name string) (*Game, error) {
	if game, ok := b.games[name]; ok {
		return game, nil
	}
	game, err := b.finder.FindGame(ctx, name)
	if err != nil {
		return nil, err
	}
	b.games[name] = game
	return game, nil
}

// storeCover uploads the cover as covers/<slug>.webp and returns that key, or
// "" when the game has no usable cover. The upload comes before the product
// update, so a run cut off in between redoes the product next time.
func (b *backfiller) storeCover(ctx context.Context, slug, imageID string) (string, error) {
	if imageID == "" {
		return "", nil
	}
	cover, err := FetchCover(ctx, b.doer, imageID)
	if isGone(err) {
		log.Printf("igdb backfill: %s: no cover (%s)", slug, errorClass(err))
		return "", nil
	}
	if err != nil {
		return "", stopAt(slug, "cover", err)
	}
	key := "covers/" + slug + ".webp"
	if err := b.up.Put(ctx, key, cover, "image/webp"); err != nil {
		return "", stopAt(slug, "upload", err)
	}
	return key, nil
}

// isGone reports a cover that asking again won't fix: IGDB refused it (4xx
// other than timeout or rate limit), or it isn't a usable WebP.
func isGone(err error) bool {
	if errors.Is(err, ErrUnusableCover) {
		return true
	}
	var status *StatusError
	return errors.As(err, &status) && status.Code/100 == 4 &&
		status.Code != http.StatusRequestTimeout && status.Code != http.StatusTooManyRequests
}

// productIGDB sets only the fields IGDB has; the query keeps the rest.
func productIGDB(slug, imageKey string, g *Game) db.SetProductIGDBParams {
	p := db.SetProductIGDBParams{
		Slug:        slug,
		ImageKey:    optionalText(imageKey),
		Description: optionalText(g.Summary),
		Publisher:   optionalText(g.Publisher),
	}
	if !g.FirstRelease.IsZero() {
		y, m, d := g.FirstRelease.UTC().Date()
		p.ReleaseDate = pgtype.Date{Time: time.Date(y, m, d, 0, 0, 0, 0, time.UTC), Valid: true}
	}
	if len(g.Developers) > 0 {
		p.Developers = g.Developers
	}
	return p
}

func optionalText(s string) pgtype.Text {
	return pgtype.Text{String: s, Valid: strings.TrimSpace(s) != ""}
}

// errorClass names what went wrong without the error's own text, which may
// carry URLs, bodies or SDK messages.
func errorClass(err error) string {
	var status *StatusError
	var netErr net.Error
	switch {
	case errors.Is(err, context.Canceled):
		return "canceled"
	case errors.Is(err, context.DeadlineExceeded):
		return "timeout"
	case errors.As(err, &status):
		return status.Error()
	case errors.Is(err, ErrUnusableCover):
		return "unusable cover"
	case errors.As(err, &netErr):
		if netErr.Timeout() {
			return "timeout"
		}
		return "network"
	default:
		return "failed"
	}
}
