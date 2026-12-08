package orders

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/Trol/Codevault/backend/internal/db"
)

// Why a discount code was refused.
const (
	ReasonUnknown     = "unknown"
	ReasonExpired     = "expired"
	ReasonMinPurchase = "min_purchase"
	ReasonUsed        = "used"
)

// ErrCodeUsed: the order's discount code was used by the same email meanwhile.
var ErrCodeUsed = errors.New("orders: discount code already used")

// Quote is what a discount code takes off a cart, or why it is refused.
// MinPurchaseCents is the code's minimum subtotal, 0 for none.
type Quote struct {
	DiscountCents, SubtotalCents, MinPurchaseCents int32
	Reason                                         string
}

// discount is a checked code: Code is canonical when Reason is empty.
type discount struct {
	Code        string
	Cents       int32
	MinPurchase int32
	Reason      string
}

// discountFor applies a sale's discount to a subtotal, never below zero.
func discountFor(kind string, value, subtotal int32) int32 {
	switch db.DiscountKind(kind) {
	case db.DiscountKindPercent:
		return int32(int64(subtotal) * int64(value) / 100)
	case db.DiscountKindAmountOff:
		return min(value, subtotal)
	}
	return 0
}

// paidUnit is what the buyer paid for one key of unit cents in an order whose
// subtotal had discountCents taken off. The key's share of the discount rounds
// up, so all keys together never give back more than was paid.
func paidUnit(unit, discountCents, subtotal int32) int32 {
	if discountCents <= 0 || subtotal <= 0 {
		return unit
	}
	return int32(int64(unit) * int64(subtotal-discountCents) / int64(subtotal))
}

// normalEmail is the form emails are stored and compared in.
func normalEmail(email string) string {
	return strings.ToLower(strings.TrimSpace(email))
}

// QuoteDiscount prices code against lines for email ("" = not known yet, so
// the "used" check is skipped). Nothing is written.
func (s *Store) QuoteDiscount(ctx context.Context, code string, lines []Line, email string, prices PriceFunc) (Quote, error) {
	if err := validateLines(lines); err != nil {
		return Quote{}, err
	}
	subtotal, err := subtotalOf(ctx, lines, prices)
	if err != nil {
		return Quote{}, err
	}
	d, err := checkDiscount(ctx, db.New(s.pool), code, subtotal, normalEmail(email), s.now())
	if err != nil {
		return Quote{}, err
	}
	return Quote{DiscountCents: d.Cents, SubtotalCents: subtotal, MinPurchaseCents: d.MinPurchase, Reason: d.Reason}, nil
}

// UserEmail is the account email of userID.
func (s *Store) UserEmail(ctx context.Context, userID string) (string, error) {
	email, err := db.New(s.pool).GetUserEmail(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNotFound
	}
	return email, err
}

func subtotalOf(ctx context.Context, lines []Line, prices PriceFunc) (int32, error) {
	units, err := unitPrices(ctx, lines, prices)
	if err != nil {
		return 0, err
	}
	return subtotalAt(lines, units), nil
}

func subtotalAt(lines []Line, units []int32) int32 {
	var subtotal int32
	for i, l := range lines {
		subtotal += units[i] * l.Qty
	}
	return subtotal
}

// checkDiscount applies the code rules: a live 'code' sale, the minimum
// purchase, and no fulfilled order of email with the same code.
func checkDiscount(ctx context.Context, q *db.Queries, code string, subtotal int32, email string, now time.Time) (discount, error) {
	sale, err := q.GetCodeSale(ctx, code)
	if errors.Is(err, pgx.ErrNoRows) {
		return discount{Reason: ReasonUnknown}, nil
	}
	if err != nil {
		return discount{}, err
	}
	minimum := sale.MinPurchaseCents.Int32
	switch {
	case now.Before(sale.StartsAt.Time) || !now.Before(sale.EndsAt.Time):
		return discount{MinPurchase: minimum, Reason: ReasonExpired}, nil
	case subtotal < minimum:
		return discount{MinPurchase: minimum, Reason: ReasonMinPurchase}, nil
	}
	if email != "" {
		used, err := q.DiscountCodeUsed(ctx, db.DiscountCodeUsedParams{
			Email: email, Code: pgtype.Text{String: sale.Code, Valid: true},
		})
		if err != nil {
			return discount{}, err
		}
		if used {
			return discount{MinPurchase: minimum, Reason: ReasonUsed}, nil
		}
	}
	cents := discountFor(string(sale.DiscountKind), sale.DiscountValue, subtotal)
	return discount{Code: sale.Code, Cents: cents, MinPurchase: minimum}, nil
}

// lockDiscountEmail serialises everything that checks or uses a code for one
// email. Callers take it before locking any order row, as CreateOrder does.
func lockDiscountEmail(ctx context.Context, q *db.Queries, email string, code pgtype.Text) error {
	if !code.Valid {
		return nil
	}
	return q.LockDiscountEmail(ctx, email)
}

// lockOrderDiscount takes the email lock of an order that carries a code.
// The order's email and code never change, so reading them unlocked is safe.
func lockOrderDiscount(ctx context.Context, q *db.Queries, read func() (db.GetOrderDiscountRow, error)) error {
	d, err := read()
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	return lockDiscountEmail(ctx, q, d.BuyerEmail, d.DiscountCode)
}

// codeTaken reports whether another fulfilled order of the same email already
// used this order's code. Callers hold the email lock.
func codeTaken(ctx context.Context, q *db.Queries, order db.LockOrderByPublicIDRow) (bool, error) {
	if !order.DiscountCode.Valid {
		return false, nil
	}
	return q.DiscountCodeUsed(ctx, db.DiscountCodeUsedParams{
		Email: order.BuyerEmail, Code: order.DiscountCode, ExceptOrder: order.PublicID,
	})
}

// declineTaken declines an order whose code was used meanwhile and frees its stock.
func declineTaken(ctx context.Context, q *db.Queries, order db.LockOrderByPublicIDRow, touched map[string]bool) error {
	if err := setOrderStatus(ctx, q, order.ID, statusDeclined, reasonDiscountUsed); err != nil {
		return err
	}
	if !order.HoldID.Valid {
		return nil
	}
	if err := releaseAll(ctx, q, order.HoldID.UUID, touched); err != nil {
		return err
	}
	return q.DetachOrderHold(ctx, order.ID)
}
