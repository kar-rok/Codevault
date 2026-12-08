// Package orders reserves key stock with holds and turns holds into orders.
package orders

import (
	"context"
	"errors"
	"fmt"
	"log"
	"maps"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Trol/Codevault/backend/internal/db"
)

const (
	// HoldTTL is how long reserved stock stays with a hold after its last refresh.
	HoldTTL = 15 * time.Minute
	// StripeHoldTTL covers 3DS and PayPal/Revolut redirects once a PaymentIntent is attached.
	StripeHoldTTL = 30 * time.Minute
)

var (
	ErrNotFound     = errors.New("orders: not found")
	ErrConflict     = errors.New("orders: conflict")
	ErrInvalid      = errors.New("orders: invalid input")
	ErrInsufficient = errors.New("orders: insufficient wallet balance")
)

// Line is one cart line: qty units of a product from a vendor.
type Line struct {
	Slug, Vendor string
	Qty          int32
}

// Shortfall reports a line that could not be fully reserved.
type Shortfall struct {
	Slug, Vendor string
	Available    int32
}

// Invalidator drops cached catalog entries whose stock counts changed.
type Invalidator interface {
	InvalidateProducts(ctx context.Context, slugs []string) error
}

type Store struct {
	pool *pgxpool.Pool
	now  func() time.Time
	inv  Invalidator
}

func NewStore(pool *pgxpool.Pool, now func() time.Time, inv Invalidator) *Store {
	return &Store{pool: pool, now: now, inv: inv}
}

// Hold creates or refreshes holdID ("" = new) to match lines exactly.
// An unknown or expired hold id gets a fresh hold.
func (s *Store) Hold(ctx context.Context, holdID string, lines []Line) (string, []Shortfall, error) {
	if err := validateLines(lines); err != nil {
		return "", nil, err
	}
	var (
		id      string
		short   []Shortfall
		touched = map[string]bool{}
	)
	err := s.inTx(ctx, func(q *db.Queries) error {
		now := s.now()
		hold, err := s.openHold(ctx, q, holdID, now, touched)
		if err != nil {
			return err
		}
		id = hold.PublicID
		short, err = reconcile(ctx, q, hold.ID, lines, now, touched)
		return err
	})
	if err != nil {
		return "", nil, err
	}
	s.invalidate(ctx, touched)
	return id, short, nil
}

// ReleaseHold returns all stock reserved by holdID.
func (s *Store) ReleaseHold(ctx context.Context, holdID string) error {
	touched := map[string]bool{}
	err := s.inTx(ctx, func(q *db.Queries) error {
		hold, err := q.GetHoldByPublicID(ctx, holdID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		return releaseAll(ctx, q, hold.ID, touched)
	})
	if err != nil {
		return err
	}
	s.invalidate(ctx, touched)
	return nil
}

func validateLines(lines []Line) error {
	seen := map[[2]string]bool{}
	for _, l := range lines {
		key := [2]string{l.Slug, l.Vendor}
		if l.Qty <= 0 || seen[key] {
			return fmt.Errorf("%w: line %s/%s", ErrInvalid, l.Slug, l.Vendor)
		}
		seen[key] = true
	}
	return nil
}

func (s *Store) inTx(ctx context.Context, fn func(q *db.Queries) error) error {
	return s.inPgxTx(ctx, func(tx pgx.Tx) error { return fn(db.New(tx)) })
}

// inPgxTx is inTx for work that also goes through the wallet package.
func (s *Store) inPgxTx(ctx context.Context, fn func(tx pgx.Tx) error) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// openHold returns the live hold for holdID with its expiry pushed out, or a
// new hold. An expired hold's leftover rows are released: once expired, other
// buyers may already have taken part of them.
func (s *Store) openHold(ctx context.Context, q *db.Queries, holdID string, now time.Time, touched map[string]bool) (db.UpsertHoldRow, error) {
	expires := timestamptz(now.Add(HoldTTL))
	if holdID != "" {
		hold, err := q.GetHoldByPublicID(ctx, holdID)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
		case err != nil:
			return db.UpsertHoldRow{}, err
		case hold.ExpiresAt.Time.After(now):
			err := q.ExtendHold(ctx, db.ExtendHoldParams{ExpiresAt: expires, HoldID: hold.ID})
			return db.UpsertHoldRow{ID: hold.ID, PublicID: hold.PublicID, ExpiresAt: expires}, err
		default:
			if err := releaseAll(ctx, q, hold.ID, touched); err != nil {
				return db.UpsertHoldRow{}, err
			}
		}
	}
	return q.UpsertHold(ctx, db.UpsertHoldParams{PublicID: newPublicID("h"), ExpiresAt: expires})
}

// reconcile makes the stock reserved by holdID match lines exactly.
func reconcile(ctx context.Context, q *db.Queries, holdID uuid.UUID, lines []Line, now time.Time, touched map[string]bool) ([]Shortfall, error) {
	held, err := heldByOffer(ctx, q, holdID)
	if err != nil {
		return nil, err
	}
	var short []Shortfall
	for _, l := range lines {
		offer, err := q.ResolveOffer(ctx, db.ResolveOfferParams{Slug: l.Slug, VendorName: l.Vendor})
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, fmt.Errorf("%w: unknown offer %s/%s", ErrInvalid, l.Slug, l.Vendor)
		}
		if err != nil {
			return nil, err
		}
		have := held[offer.OfferID]
		delete(held, offer.OfferID)
		got, err := matchQty(ctx, q, holdID, offer.OfferID, have.ids, l.Qty, now)
		if err != nil {
			return nil, err
		}
		if got != int32(len(have.ids)) {
			touched[l.Slug] = true
		}
		if got < l.Qty {
			short = append(short, Shortfall{Slug: l.Slug, Vendor: l.Vendor, Available: got})
		}
	}
	for _, dropped := range held {
		if err := q.ReleaseStock(ctx, dropped.ids); err != nil {
			return nil, err
		}
		touched[dropped.slug] = true
	}
	return short, nil
}

// matchQty releases surplus or reserves missing rows; returns rows now held.
func matchQty(ctx context.Context, q *db.Queries, holdID, offerID uuid.UUID, held []uuid.UUID, qty int32, now time.Time) (int32, error) {
	n := int32(len(held))
	if n > qty {
		return qty, q.ReleaseStock(ctx, held[qty:])
	}
	if n == qty {
		return n, nil
	}
	free, err := q.LockFreeStock(ctx, db.LockFreeStockParams{OfferID: offerID, Now: timestamptz(now), RowLimit: qty - n})
	if err != nil {
		return 0, err
	}
	if len(free) > 0 {
		err = q.ReserveStock(ctx, db.ReserveStockParams{HoldID: uuid.NullUUID{UUID: holdID, Valid: true}, Ids: free})
	}
	return n + int32(len(free)), err
}

type heldStock struct {
	slug string
	ids  []uuid.UUID
}

func heldByOffer(ctx context.Context, q *db.Queries, holdID uuid.UUID) (map[uuid.UUID]heldStock, error) {
	rows, err := q.ListHeldStock(ctx, uuid.NullUUID{UUID: holdID, Valid: true})
	if err != nil {
		return nil, err
	}
	held := map[uuid.UUID]heldStock{}
	for _, r := range rows {
		h := held[r.OfferID]
		h.slug = r.ProductSlug
		h.ids = append(h.ids, r.ID)
		held[r.OfferID] = h
	}
	return held, nil
}

func releaseAll(ctx context.Context, q *db.Queries, holdID uuid.UUID, touched map[string]bool) error {
	held, err := heldByOffer(ctx, q, holdID)
	if err != nil {
		return err
	}
	for _, h := range held {
		touched[h.slug] = true
	}
	return q.ReleaseHoldStock(ctx, uuid.NullUUID{UUID: holdID, Valid: true})
}

// invalidate is best effort: the stock change is committed, and stale cache
// entries expire on their own TTL. Failures are logged so they're visible.
func (s *Store) invalidate(ctx context.Context, touched map[string]bool) {
	if len(touched) == 0 {
		return
	}
	slugs := slices.Sorted(maps.Keys(touched))
	if err := s.inv.InvalidateProducts(ctx, slugs); err != nil {
		log.Printf("orders: invalidate %v: %v", slugs, err)
	}
}

func timestamptz(t time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: t, Valid: true}
}
