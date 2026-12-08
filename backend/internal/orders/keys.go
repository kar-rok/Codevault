package orders

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/wallet"
)

// Owner carries the proofs a caller has; any one that fits the order is enough.
type Owner struct{ UserID, OrderID, Token string }

type ItemView struct {
	ProductSlug, ProductName, Vendor string
	ImageKey                         string
	Qty, UnitCents                   int32
}

// KeyView carries Code only once the key is revealed. RefundCents is what
// returning the key gives back (or gave back), RefundTo where it goes.
type KeyView struct {
	ID, ProductSlug, ProductName, Vendor string
	ProductImageKey                      string
	UnitCents                            int32
	State                                string
	Code                                 string
	RevealedAt, RefundedAt               *time.Time
	RefundCents                          int32
	RefundTo                             string
	// RefundOwed: returned to the card, Stripe refund not recorded yet.
	RefundOwed bool
}

// ReturnResult is a returned key and, while its card refund is owed, what
// the caller must refund through Stripe.
type ReturnResult struct {
	Key               KeyView
	StripeRefundCents int32
	PaymentIntentID   string
}

type OrderView struct {
	ID, Status, Method, Email string
	PaymentIntentID           string
	DiscountCode              string
	Subtotal, Fee, Total      int32
	// Discount is taken off Subtotal; Total is already net of it.
	Discount  int32
	CreatedAt time.Time
	// PaidAt is when money was taken; nil if never, or paid before it was recorded.
	PaidAt *time.Time
	// DeclineReason says why a declined or paid_unfulfilled order got no keys; "" when unknown.
	DeclineReason string
	Items         []ItemView
	Keys          []KeyView
}

const (
	keyRevealed = "revealed"
	keyRefunded = "refunded"
	// Where a return's money goes.
	toWallet = "wallet"
	toCard   = "card"
)

// refundFor is the one rule for what a return gives back, from what the key
// was paid (see paidUnit). Account orders that took money credit the wallet,
// less the cashback the key earned, so buy-and-return can't make money; guest
// card orders refund the paid price to the card (guests earn no cashback);
// mock-bank orders return nothing.
func refundFor(orderUserID pgtype.Text, paidMoney, paidByCard bool, unitCents int32) (int32, string) {
	switch {
	case !paidMoney:
		return 0, ""
	case orderUserID.Valid:
		cents := int32(wallet.ReturnRefundCents(int64(unitCents)))
		if cents <= 0 {
			return 0, ""
		}
		return cents, toWallet
	case paidByCard && unitCents > 0:
		return unitCents, toCard
	}
	return 0, ""
}

// GetOrder returns the order if o owns it; otherwise ErrNotFound, so a
// caller cannot tell a foreign order from a missing one.
func (s *Store) GetOrder(ctx context.Context, id string, o Owner) (OrderView, error) {
	q := db.New(s.pool)
	row, err := q.GetOrderByPublicID(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return OrderView{}, ErrNotFound
	}
	if err != nil {
		return OrderView{}, err
	}
	if !owns(o, row.PublicID, row.UserID, row.AccessTokenHash, row.EmailTokenHash) {
		return OrderView{}, ErrNotFound
	}
	return buildOrderView(ctx, q, row)
}

// OrderByToken returns the order opened by token: the checkout access token
// or the one minted for the purchase email.
func (s *Store) OrderByToken(ctx context.Context, token string) (OrderView, error) {
	q := db.New(s.pool)
	row, err := q.GetOrderByTokenHash(ctx, hashToken(token))
	if errors.Is(err, pgx.ErrNoRows) {
		return OrderView{}, ErrNotFound
	}
	if err != nil {
		return OrderView{}, err
	}
	return buildOrderView(ctx, q, row)
}

func (s *Store) ListOrders(ctx context.Context, account string) ([]OrderView, error) {
	q := db.New(s.pool)
	rows, err := q.ListOrdersByUser(ctx, pgtype.Text{String: account, Valid: true})
	if err != nil {
		return nil, err
	}
	views := make([]OrderView, 0, len(rows))
	for _, r := range rows {
		v, err := buildOrderView(ctx, q, r)
		if err != nil {
			return nil, err
		}
		views = append(views, v)
	}
	return views, nil
}

func (s *Store) ListKeys(ctx context.Context, account string) ([]KeyView, error) {
	rows, err := db.New(s.pool).ListKeysByUser(ctx, pgtype.Text{String: account, Valid: true})
	if err != nil {
		return nil, err
	}
	keys := make([]KeyView, 0, len(rows))
	for _, r := range rows {
		keys = append(keys, keyView(keyRow{
			id: r.PublicID, state: r.State, code: r.Code, slug: r.ProductSlug, name: r.ProductName, imageKey: r.ProductImageKey, vendor: r.VendorName,
			unit: r.UnitCents, orderSubtotal: r.OrderSubtotalCents, orderDiscount: r.OrderDiscountCents,
			revealed: r.RevealedAt, refunded: r.RefundedAt,
			orderUserID: r.OrderUserID, paidMoney: r.OrderPaidMoney, paidByCard: r.OrderPaidByCard, stripeRefundID: r.StripeRefundID,
		}))
	}
	return keys, nil
}

// RevealKey shows the code of an owned key. Revealing an already revealed key
// returns it unchanged; a returned key is ErrConflict.
func (s *Store) RevealKey(ctx context.Context, keyID string, o Owner) (KeyView, error) {
	var view KeyView
	err := s.inTx(ctx, func(q *db.Queries) error {
		key, err := ownedKey(ctx, q, keyID, o)
		if err != nil {
			return err
		}
		_, err = q.RevealKey(ctx, db.RevealKeyParams{PublicID: keyID, OrderID: key.OrderID})
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if key, err = q.GetKeyByPublicID(ctx, keyID); err != nil {
			return err
		}
		if key.State != keyRevealed {
			return fmt.Errorf("%w: key %s is %s", ErrConflict, keyID, key.State)
		}
		view = keyFromRow(key)
		return nil
	})
	return view, err
}

// ReturnKey refunds an owned unrevealed key and puts its code back on sale.
// The money goes where refundFor says: the wallet is credited here; a card
// refund is left to the caller (StripeRefundCents) and recorded with
// RecordKeyRefund. Returning a key whose card refund is still owed answers
// the same result again, so the caller can retry; any other returned key is
// ErrConflict.
func (s *Store) ReturnKey(ctx context.Context, keyID string, o Owner) (ReturnResult, error) {
	var res ReturnResult
	released := false
	err := s.inPgxTx(ctx, func(tx pgx.Tx) error {
		q := db.New(tx)
		key, err := ownedKey(ctx, q, keyID, o)
		if err != nil {
			return err
		}
		if key.State == keyRefunded && keyFromRow(key).RefundOwed {
			res = returnResult(key)
			return nil
		}
		refunded, err := q.RefundKey(ctx, db.RefundKeyParams{PublicID: keyID, OrderID: key.OrderID})
		if errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("%w: key %s cannot be returned", ErrConflict, keyID)
		}
		if err != nil {
			return err
		}
		if err := q.ReleaseStockRow(ctx, refunded.StockID); err != nil {
			return err
		}
		if err := refundToWallet(ctx, tx, key); err != nil {
			return err
		}
		key.State, key.RefundedAt, key.Code = keyRefunded, refunded.RefundedAt, ""
		res, released = returnResult(key), true
		return nil
	})
	if err != nil {
		return ReturnResult{}, err
	}
	if released {
		s.invalidate(ctx, map[string]bool{res.Key.ProductSlug: true})
	}
	return res, nil
}

func returnResult(key db.GetKeyByPublicIDRow) ReturnResult {
	res := ReturnResult{Key: keyFromRow(key)}
	if res.Key.RefundOwed {
		res.StripeRefundCents, res.PaymentIntentID = res.Key.RefundCents, key.OrderPaymentIntentID.String
	}
	return res
}

func refundToWallet(ctx context.Context, tx pgx.Tx, key db.GetKeyByPublicIDRow) error {
	paid := paidUnit(key.UnitCents, key.OrderDiscountCents, key.OrderSubtotalCents)
	cents, to := refundFor(key.OrderUserID, key.OrderPaidMoney, key.OrderPaidByCard, paid)
	if to != toWallet {
		return nil
	}
	return wallet.Credit(ctx, tx, key.OrderUserID.String, wallet.KindRefund, int64(cents), key.OrderPublicID)
}

// RecordKeyRefund stores the Stripe refund of an owned, returned card key.
// The first id wins; the same id again is a no-op, any other is ErrConflict,
// as is a key that owes no card refund.
func (s *Store) RecordKeyRefund(ctx context.Context, keyID string, o Owner, refundID string) (KeyView, error) {
	var view KeyView
	err := s.inTx(ctx, func(q *db.Queries) error {
		key, err := ownedKey(ctx, q, keyID, o)
		if err != nil {
			return err
		}
		if key.State != keyRefunded || keyFromRow(key).RefundTo != toCard {
			return fmt.Errorf("%w: key %s owes no card refund", ErrConflict, keyID)
		}
		if !key.StripeRefundID.Valid {
			n, err := q.RecordKeyRefund(ctx, db.RecordKeyRefundParams{PublicID: keyID, StripeRefundID: pgtype.Text{String: refundID, Valid: true}})
			if err != nil {
				return err
			}
			// Zero rows: a concurrent call recorded first; compare with its id.
			if n == 0 {
				if key, err = q.GetKeyByPublicID(ctx, keyID); err != nil {
					return err
				}
			} else {
				key.StripeRefundID = pgtype.Text{String: refundID, Valid: true}
			}
		}
		if key.StripeRefundID.String != refundID {
			return fmt.Errorf("%w: key %s already has a refund", ErrConflict, keyID)
		}
		view = keyFromRow(key)
		return nil
	})
	return view, err
}

// ownedKey loads keyID if o owns its order; otherwise ErrNotFound.
func ownedKey(ctx context.Context, q *db.Queries, keyID string, o Owner) (db.GetKeyByPublicIDRow, error) {
	key, err := q.GetKeyByPublicID(ctx, keyID)
	if errors.Is(err, pgx.ErrNoRows) {
		return key, ErrNotFound
	}
	if err != nil {
		return key, err
	}
	if !owns(o, key.OrderPublicID, key.OrderUserID, key.OrderTokenHash, key.OrderEmailTokenHash) {
		return db.GetKeyByPublicIDRow{}, ErrNotFound
	}
	return key, nil
}

// owns applies the ownership rule: an account order belongs to its account;
// a guest order to the browser that paid (cv_last_order) or the token holder.
// Either token (checkout or purchase email) also opens account orders.
func owns(o Owner, orderID string, account pgtype.Text, tokenHash, emailTokenHash []byte) bool {
	if o.Token != "" {
		sum := hashToken(o.Token)
		if subtle.ConstantTimeCompare(sum, tokenHash) == 1 || subtle.ConstantTimeCompare(sum, emailTokenHash) == 1 {
			return true
		}
	}
	if account.Valid {
		return o.UserID != "" && o.UserID == account.String
	}
	return o.OrderID != "" && o.OrderID == orderID
}

func hashToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

func buildOrderView(ctx context.Context, q *db.Queries, o db.Order) (OrderView, error) {
	items, err := q.ListOrderItems(ctx, o.ID)
	if err != nil {
		return OrderView{}, err
	}
	keys, err := q.ListKeysByOrder(ctx, o.ID)
	if err != nil {
		return OrderView{}, err
	}
	v := OrderView{
		ID: o.PublicID, Status: o.Status, Method: o.Method, Email: o.BuyerEmail, PaymentIntentID: o.PaymentIntentID.String,
		DiscountCode: o.DiscountCode.String, Discount: o.DiscountCents,
		Subtotal: o.SubtotalCents, Fee: o.FeeCents, Total: o.TotalCents, CreatedAt: o.CreatedAt.Time,
		PaidAt: timePtr(o.PaidAt), DeclineReason: o.DeclineReason.String,
		Items: make([]ItemView, 0, len(items)), Keys: make([]KeyView, 0, len(keys)),
	}
	for _, it := range items {
		v.Items = append(v.Items, ItemView{
			ProductSlug: it.ProductSlug, ProductName: it.ProductName, Vendor: it.VendorName, ImageKey: it.ProductImageKey.String,
			Qty: it.Qty, UnitCents: it.UnitCents,
		})
	}
	for _, k := range keys {
		v.Keys = append(v.Keys, keyView(keyRow{
			id: k.PublicID, state: k.State, code: k.Code, slug: k.ProductSlug, name: k.ProductName, imageKey: k.ProductImageKey, vendor: k.VendorName,
			unit: k.UnitCents, orderSubtotal: k.OrderSubtotalCents, orderDiscount: k.OrderDiscountCents,
			revealed: k.RevealedAt, refunded: k.RefundedAt,
			orderUserID: k.OrderUserID, paidMoney: k.OrderPaidMoney, paidByCard: k.OrderPaidByCard, stripeRefundID: k.StripeRefundID,
		}))
	}
	return v, nil
}

func keyFromRow(k db.GetKeyByPublicIDRow) KeyView {
	return keyView(keyRow{
		id: k.PublicID, state: k.State, code: k.Code, slug: k.ProductSlug, name: k.ProductName, imageKey: k.ProductImageKey, vendor: k.VendorName,
		unit: k.UnitCents, orderSubtotal: k.OrderSubtotalCents, orderDiscount: k.OrderDiscountCents,
		revealed: k.RevealedAt, refunded: k.RefundedAt,
		orderUserID: k.OrderUserID, paidMoney: k.OrderPaidMoney, paidByCard: k.OrderPaidByCard, stripeRefundID: k.StripeRefundID,
	})
}

// keyRow is what the key queries share.
type keyRow struct {
	id, state, code, slug, name, vendor string
	imageKey                            pgtype.Text
	unit, orderSubtotal, orderDiscount  int32
	revealed, refunded                  pgtype.Timestamptz
	orderUserID                         pgtype.Text
	paidMoney, paidByCard               bool
	stripeRefundID                      pgtype.Text
}

func keyView(r keyRow) KeyView {
	code := r.code
	if r.state != keyRevealed {
		code = ""
	}
	cents, to := refundFor(r.orderUserID, r.paidMoney, r.paidByCard, paidUnit(r.unit, r.orderDiscount, r.orderSubtotal))
	return KeyView{
		ID: r.id, ProductSlug: r.slug, ProductName: r.name, ProductImageKey: r.imageKey.String, Vendor: r.vendor, UnitCents: r.unit,
		State: r.state, Code: code, RevealedAt: timePtr(r.revealed), RefundedAt: timePtr(r.refunded),
		RefundCents: cents, RefundTo: to,
		RefundOwed: r.state == keyRefunded && to == toCard && !r.stripeRefundID.Valid,
	}
}

func timePtr(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	return &t.Time
}
