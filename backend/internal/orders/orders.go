package orders

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/wallet"
)

// PriceFunc returns the final unit price in cents for each line, in order.
type PriceFunc func(ctx context.Context, lines []Line) ([]int32, error)

type NewOrder struct {
	HoldID        string
	Lines         []Line
	Method        Method
	Email, UserID string
	// DiscountCode is applied when it passes the code rules; "" for none.
	DiscountCode string
}

// Created holds the new order, or only Short when stock ran out, or only
// DiscountReason when the code was refused.
type Created struct {
	OrderID, AccessToken string
	Short                []Shortfall
	DiscountReason       string
}

const (
	statusIncomplete      = "incomplete"
	statusFulfilled       = "fulfilled"
	statusDeclined        = "declined"
	statusPaidUnfulfilled = "paid_unfulfilled"
)

// Why an order was declined or paid without keys, as stored in decline_reason.
const (
	reasonBankDeclined = "bank_declined"
	reasonDiscountUsed = "discount_used"
	reasonSuperseded   = "superseded"
	reasonOutOfStock   = "out_of_stock"
)

// CreateOrder re-holds the lines (extending the hold) and records an
// incomplete order against it. Any shortfall or a refused discount code
// means no order is created.
func (s *Store) CreateOrder(ctx context.Context, in NewOrder, prices PriceFunc) (Created, error) {
	if err := validateNewOrder(in); err != nil {
		return Created{}, err
	}
	in.Email = normalEmail(in.Email)
	units, err := unitPrices(ctx, in.Lines, prices)
	if err != nil {
		return Created{}, err
	}
	token, tokenHash := newAccessToken()
	var (
		created Created
		touched = map[string]bool{}
	)
	err = s.inTx(ctx, func(q *db.Queries) error {
		now := s.now()
		disc, err := s.orderDiscount(ctx, q, in, subtotalAt(in.Lines, units), now)
		if err != nil || disc.Reason != "" {
			created = Created{DiscountReason: disc.Reason}
			return err
		}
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
		orderID, err := insertOrder(ctx, q, in, units, disc, hold.ID, tokenHash)
		created = Created{OrderID: orderID, AccessToken: token}
		return err
	})
	if err != nil {
		return Created{}, err
	}
	s.invalidate(ctx, touched)
	return created, nil
}

func unitPrices(ctx context.Context, lines []Line, prices PriceFunc) ([]int32, error) {
	units, err := prices(ctx, lines)
	if err != nil {
		return nil, err
	}
	if len(units) != len(lines) {
		return nil, fmt.Errorf("orders: %d prices for %d lines", len(units), len(lines))
	}
	return units, nil
}

// orderDiscount checks in.DiscountCode under the buyer's email lock; the
// lock is the first one CreateOrder takes. No code is no discount.
func (s *Store) orderDiscount(ctx context.Context, q *db.Queries, in NewOrder, subtotal int32, now time.Time) (discount, error) {
	if in.DiscountCode == "" {
		return discount{}, nil
	}
	if err := q.LockDiscountEmail(ctx, in.Email); err != nil {
		return discount{}, err
	}
	return checkDiscount(ctx, q, in.DiscountCode, subtotal, in.Email, now)
}

// Settle finishes an incomplete order paid by a mock bank. Approve sells the
// held stock as keys and credits a signed-in buyer's cashback; decline marks it
// declined and, unless keepHold, releases the hold. Only an incomplete order
// can be settled, which makes repeated settles safe. Wallet orders and orders
// with a PaymentIntent are paid only through PayWithWallet and SettleStripeOrder.
// Approving an order whose discount code the same email used meanwhile
// declines it instead and answers ErrConflict.
func (s *Store) Settle(ctx context.Context, orderID string, approve, keepHold bool) error {
	touched := map[string]bool{}
	taken := false
	err := s.inPgxTx(ctx, func(tx pgx.Tx) error {
		q := db.New(tx)
		if err := lockOrderDiscount(ctx, q, func() (db.GetOrderDiscountRow, error) { return q.GetOrderDiscount(ctx, orderID) }); err != nil {
			return err
		}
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
			if Method(order.Method) == MethodWallet || order.PaymentIntentID.Valid {
				return fmt.Errorf("%w: order %s is not paid by a mock bank", ErrConflict, orderID)
			}
			if taken, err = codeTaken(ctx, q, order); err != nil {
				return err
			}
			if taken {
				return declineTaken(ctx, q, order, touched)
			}
			// A mock bank takes no money, so it earns no cashback.
			return fulfil(ctx, q, order.ID, order.HoldID, touched)
		}
		if err := setOrderStatus(ctx, q, order.ID, statusDeclined, reasonBankDeclined); err != nil {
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
	if taken {
		return fmt.Errorf("%w: order %s: %w", ErrConflict, orderID, ErrCodeUsed)
	}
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

// insertOrder records the order; the fee is charged on the discounted subtotal.
func insertOrder(ctx context.Context, q *db.Queries, in NewOrder, units []int32, disc discount, holdID uuid.UUID, tokenHash []byte) (string, error) {
	subtotal := subtotalAt(in.Lines, units)
	net := subtotal - disc.Cents
	fee, _ := FeeCents(in.Method, net)
	publicID := newPublicID("o")
	row, err := q.InsertOrder(ctx, db.InsertOrderParams{
		PublicID:        publicID,
		BuyerEmail:      in.Email,
		UserID:          pgtype.Text{String: in.UserID, Valid: in.UserID != ""},
		AccessTokenHash: tokenHash,
		Method:          string(in.Method),
		SubtotalCents:   subtotal,
		FeeCents:        fee,
		TotalCents:      net + fee,
		HoldID:          uuid.NullUUID{UUID: holdID, Valid: true},
		DiscountCode:    pgtype.Text{String: disc.Code, Valid: disc.Code != ""},
		DiscountCents:   disc.Cents,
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
	if err := setOrderStatus(ctx, q, orderID, statusFulfilled, ""); err != nil {
		return err
	}
	return q.DetachOrderHold(ctx, orderID)
}

// setOrderStatus records status with its decline reason ("" for none); the
// query stamps paid_at when the status means money was taken.
func setOrderStatus(ctx context.Context, q *db.Queries, orderID uuid.UUID, status, reason string) error {
	return q.SetOrderStatus(ctx, db.SetOrderStatusParams{
		Status: status, DeclineReason: pgtype.Text{String: reason, Valid: reason != ""}, OrderID: orderID,
	})
}

// tryFulfil runs fulfil in a savepoint: false when the hold lost stock, with
// the partial sale undone so the caller can still record the outcome.
func tryFulfil(ctx context.Context, tx pgx.Tx, orderID uuid.UUID, holdID uuid.NullUUID, touched map[string]bool) (bool, error) {
	sp, err := tx.Begin(ctx)
	if err != nil {
		return false, err
	}
	if err := fulfil(ctx, db.New(sp), orderID, holdID, touched); err != nil {
		_ = sp.Rollback(ctx)
		if errors.Is(err, ErrConflict) {
			return false, nil
		}
		return false, err
	}
	return true, sp.Commit(ctx)
}

// creditCashback credits a signed-in buyer's cashback on a paid order total.
func creditCashback(ctx context.Context, tx pgx.Tx, userID pgtype.Text, totalCents int32, orderID string) error {
	cents := wallet.CashbackCents(int64(totalCents))
	if !userID.Valid || cents <= 0 {
		return nil
	}
	return wallet.Credit(ctx, tx, userID.String, wallet.KindCashback, cents, orderID)
}

// newAccessToken returns a bearer token and the sha256 digest that is stored.
func newAccessToken() (string, []byte) {
	buf := make([]byte, 32)
	_, _ = rand.Read(buf)
	token := base64.RawURLEncoding.EncodeToString(buf)
	sum := sha256.Sum256([]byte(token))
	return token, sum[:]
}
