package orders

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/Trol/Codevault/backend/internal/db"
)

// PriceFunc returns the final unit price in cents for each line, in order.
type PriceFunc func(ctx context.Context, lines []Line) ([]int32, error)

type NewOrder struct {
	HoldID         string
	Lines          []Line
	Method         Method
	Email, Account string
}

// Created holds the new order, or only Short when stock ran out.
type Created struct {
	OrderID, AccessToken string
	Short                []Shortfall
}

const (
	statusIncomplete = "incomplete"
	statusFulfilled  = "fulfilled"
	statusDeclined   = "declined"
)

// CreateOrder re-holds the lines (extending the hold) and records an
// incomplete order against it. Any shortfall means no order is created.
func (s *Store) CreateOrder(ctx context.Context, in NewOrder, prices PriceFunc) (Created, error) {
	if err := validateNewOrder(in); err != nil {
		return Created{}, err
	}
	units, err := prices(ctx, in.Lines)
	if err != nil {
		return Created{}, err
	}
	if len(units) != len(in.Lines) {
		return Created{}, fmt.Errorf("orders: %d prices for %d lines", len(units), len(in.Lines))
	}
	token, tokenHash := newAccessToken()
	var (
		created Created
		touched = map[string]bool{}
	)
	err = s.inTx(ctx, func(q *db.Queries) error {
		now := s.now()
		hold, err := s.openHold(ctx, q, in.HoldID, now, touched)
		if err != nil {
			return err
		}
		short, err := reconcile(ctx, q, hold.ID, in.Lines, now, touched)
		if err != nil || len(short) > 0 {
			created = Created{Short: short}
			return err
		}
		if err := q.DeclineIncompleteOnHold(ctx, uuid.NullUUID{UUID: hold.ID, Valid: true}); err != nil {
			return err
		}
		orderID, err := insertOrder(ctx, q, in, units, hold.ID, tokenHash)
		created = Created{OrderID: orderID, AccessToken: token}
		return err
	})
	if err != nil {
		return Created{}, err
	}
	s.invalidate(ctx, touched)
	return created, nil
}

// Settle finishes an incomplete order. Approve sells the held stock as keys;
// decline marks it declined and, unless keepHold, releases the hold. Only an
// incomplete order can be settled, which makes repeated settles safe.
func (s *Store) Settle(ctx context.Context, orderID string, approve, keepHold bool) error {
	touched := map[string]bool{}
	err := s.inTx(ctx, func(q *db.Queries) error {
		order, err := q.LockOrderByPublicID(ctx, orderID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if order.Status != statusIncomplete {
			return fmt.Errorf("%w: order %s is %s", ErrConflict, orderID, order.Status)
		}
		if approve {
			return fulfil(ctx, q, order.ID, order.HoldID, touched)
		}
		if err := q.SetOrderStatus(ctx, db.SetOrderStatusParams{Status: statusDeclined, OrderID: order.ID}); err != nil {
			return err
		}
		if keepHold || !order.HoldID.Valid {
			return nil
		}
		return releaseAll(ctx, q, order.HoldID.UUID, touched)
	})
	if err != nil {
		return err
	}
	s.invalidate(ctx, touched)
	return nil
}

func validateNewOrder(in NewOrder) error {
	if _, ok := FeeCents(in.Method, 0); !ok {
		return fmt.Errorf("%w: method %q", ErrInvalid, in.Method)
	}
	if in.Email == "" || len(in.Lines) == 0 {
		return fmt.Errorf("%w: email and lines are required", ErrInvalid)
	}
	return validateLines(in.Lines)
}

func insertOrder(ctx context.Context, q *db.Queries, in NewOrder, units []int32, holdID uuid.UUID, tokenHash []byte) (string, error) {
	var subtotal int32
	for i, l := range in.Lines {
		subtotal += units[i] * l.Qty
	}
	fee, _ := FeeCents(in.Method, subtotal)
	publicID := newPublicID("o")
	row, err := q.InsertOrder(ctx, db.InsertOrderParams{
		PublicID:        publicID,
		BuyerEmail:      in.Email,
		Account:         pgtype.Text{String: in.Account, Valid: in.Account != ""},
		AccessTokenHash: tokenHash,
		Method:          string(in.Method),
		SubtotalCents:   subtotal,
		FeeCents:        fee,
		TotalCents:      subtotal + fee,
		HoldID:          uuid.NullUUID{UUID: holdID, Valid: true},
	})
	if err != nil {
		return "", err
	}
	for i, l := range in.Lines {
		offer, err := q.ResolveOffer(ctx, db.ResolveOfferParams{Slug: l.Slug, VendorName: l.Vendor})
		if err != nil {
			return "", err
		}
		_, err = q.InsertOrderItem(ctx, db.InsertOrderItemParams{OrderID: row.ID, OfferID: offer.OfferID, Qty: l.Qty, UnitCents: units[i]})
		if err != nil {
			return "", err
		}
	}
	return publicID, nil
}

// fulfil sells the held stock, issuing one key per sold row to the order
// item of the same offer.
func fulfil(ctx context.Context, q *db.Queries, orderID uuid.UUID, holdID uuid.NullUUID, touched map[string]bool) error {
	items, err := q.ListOrderItems(ctx, orderID)
	if err != nil {
		return err
	}
	itemByOffer := map[uuid.UUID]uuid.UUID{}
	var want int32
	for _, it := range items {
		want += it.Qty
		itemByOffer[it.OfferID] = it.ID
		touched[it.ProductSlug] = true
	}
	sold, err := q.SellHeldStock(ctx, holdID)
	if err != nil {
		return err
	}
	// The hold may have expired and lost rows to another buyer.
	if int32(len(sold)) != want {
		return fmt.Errorf("%w: %d of %d held keys left", ErrConflict, len(sold), want)
	}
	for _, st := range sold {
		item, ok := itemByOffer[st.OfferID]
		if !ok {
			return fmt.Errorf("%w: held stock not in order", ErrConflict)
		}
		if _, err := q.InsertKey(ctx, db.InsertKeyParams{PublicID: newPublicID("k"), OrderItemID: item, StockID: st.ID}); err != nil {
			return err
		}
	}
	if err := q.SetOrderStatus(ctx, db.SetOrderStatusParams{Status: statusFulfilled, OrderID: orderID}); err != nil {
		return err
	}
	return q.DetachOrderHold(ctx, orderID)
}

// newAccessToken returns a bearer token and the sha256 digest that is stored.
func newAccessToken() (string, []byte) {
	buf := make([]byte, 32)
	_, _ = rand.Read(buf)
	token := base64.RawURLEncoding.EncodeToString(buf)
	sum := sha256.Sum256([]byte(token))
	return token, sum[:]
}
