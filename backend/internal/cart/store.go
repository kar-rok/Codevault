// Package cart keeps signed-in users' carts in Postgres.
package cart

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Trol/Codevault/backend/internal/db"
)

// MaxQty caps a line's quantity, as the frontend's cart does.
const MaxQty = 10

// Line is qty units of a product from a vendor; carts hold no prices.
type Line struct {
	Slug   string `json:"slug"`
	Vendor string `json:"vendor"`
	Qty    int32  `json:"qty"`
}

type Store struct{ pool *pgxpool.Pool }

func NewStore(pool *pgxpool.Pool) *Store { return &Store{pool: pool} }

// Get returns userID's cart; a missing or expired cart is empty.
func (s *Store) Get(ctx context.Context, userID string) ([]Line, error) {
	raw, err := db.New(s.pool).GetCart(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var lines []Line
	if err := json.Unmarshal(raw, &lines); err != nil {
		return nil, err
	}
	return lines, nil
}

// Set replaces userID's cart with lines, normalised, and returns what was
// stored. No lines deletes the cart.
func (s *Store) Set(ctx context.Context, userID string, lines []Line) ([]Line, error) {
	lines = normalise(lines)
	q := db.New(s.pool)
	if len(lines) == 0 {
		return nil, q.DeleteCart(ctx, userID)
	}
	raw, err := json.Marshal(lines)
	if err != nil {
		return nil, err
	}
	return lines, q.UpsertCart(ctx, db.UpsertCartParams{UserID: userID, Lines: raw})
}

// normalise merges lines of the same product and vendor, in first-seen
// order, capping each quantity at MaxQty.
func normalise(lines []Line) []Line {
	out := make([]Line, 0, len(lines))
	at := map[[2]string]int{}
	for _, l := range lines {
		key := [2]string{l.Slug, l.Vendor}
		if i, ok := at[key]; ok {
			out[i].Qty = min(MaxQty, out[i].Qty+l.Qty)
			continue
		}
		at[key] = len(out)
		l.Qty = min(MaxQty, l.Qty)
		out = append(out, l)
	}
	return out
}
