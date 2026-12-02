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
)

// Owner carries the proofs a caller has; any one that fits the order is enough.
// TODO(auth): Account is trusted from the frontend's mock session.
type Owner struct{ Account, OrderID, Token string }

type ItemView struct {
	ProductSlug, ProductName, Vendor string
	Qty, UnitCents                   int32
}

// KeyView carries Code only once the key is revealed.
type KeyView struct {
	ID, ProductSlug, ProductName, Vendor string
	UnitCents                            int32
	State                                string
	Code                                 string
	RevealedAt, RefundedAt               *time.Time
}

type OrderView struct {
	ID, Status, Method, Email string
	Subtotal, Fee, Total      int32
	CreatedAt                 time.Time
	Items                     []ItemView
	Keys                      []KeyView
}

const keyRevealed = "revealed"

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
	if !owns(o, row.PublicID, row.Account, row.AccessTokenHash) {
		return OrderView{}, ErrNotFound
	}
	return buildOrderView(ctx, q, row)
}

// OrderByToken returns the order whose emailed access token is token.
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
	rows, err := q.ListOrdersByAccount(ctx, pgtype.Text{String: account, Valid: true})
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
	rows, err := db.New(s.pool).ListKeysByAccount(ctx, pgtype.Text{String: account, Valid: true})
	if err != nil {
		return nil, err
	}
	keys := make([]KeyView, 0, len(rows))
	for _, r := range rows {
		keys = append(keys, keyView(r.PublicID, r.State, r.Code, r.ProductSlug, r.ProductName, r.VendorName, r.UnitCents, r.RevealedAt, r.RefundedAt))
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
// TODO(stripe): issue the real refund.
func (s *Store) ReturnKey(ctx context.Context, keyID string, o Owner) (KeyView, error) {
	var view KeyView
	err := s.inTx(ctx, func(q *db.Queries) error {
		key, err := ownedKey(ctx, q, keyID, o)
		if err != nil {
			return err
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
		key.State, key.RefundedAt, key.Code = "refunded", refunded.RefundedAt, ""
		view = keyFromRow(key)
		return nil
	})
	if err != nil {
		return KeyView{}, err
	}
	s.invalidate(ctx, map[string]bool{view.ProductSlug: true})
	return view, nil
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
	if !owns(o, key.OrderPublicID, key.OrderAccount, key.OrderTokenHash) {
		return db.GetKeyByPublicIDRow{}, ErrNotFound
	}
	return key, nil
}

// owns applies the ownership rule: an account order belongs to its account;
// a guest order to the browser that paid (cv_last_order) or the token holder.
// The emailed token also opens account orders.
func owns(o Owner, orderID string, account pgtype.Text, tokenHash []byte) bool {
	if o.Token != "" && subtle.ConstantTimeCompare(hashToken(o.Token), tokenHash) == 1 {
		return true
	}
	if account.Valid {
		return o.Account != "" && o.Account == account.String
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
		ID: o.PublicID, Status: o.Status, Method: o.Method, Email: o.BuyerEmail,
		Subtotal: o.SubtotalCents, Fee: o.FeeCents, Total: o.TotalCents, CreatedAt: o.CreatedAt.Time,
		Items: make([]ItemView, 0, len(items)), Keys: make([]KeyView, 0, len(keys)),
	}
	for _, it := range items {
		v.Items = append(v.Items, ItemView{ProductSlug: it.ProductSlug, ProductName: it.ProductName, Vendor: it.VendorName, Qty: it.Qty, UnitCents: it.UnitCents})
	}
	for _, k := range keys {
		v.Keys = append(v.Keys, keyView(k.PublicID, k.State, k.Code, k.ProductSlug, k.ProductName, k.VendorName, k.UnitCents, k.RevealedAt, k.RefundedAt))
	}
	return v, nil
}

func keyFromRow(k db.GetKeyByPublicIDRow) KeyView {
	return keyView(k.PublicID, k.State, k.Code, k.ProductSlug, k.ProductName, k.VendorName, k.UnitCents, k.RevealedAt, k.RefundedAt)
}

func keyView(id, state, code, slug, name, vendor string, unit int32, revealed, refunded pgtype.Timestamptz) KeyView {
	if state != keyRevealed {
		code = ""
	}
	return KeyView{
		ID: id, ProductSlug: slug, ProductName: name, Vendor: vendor, UnitCents: unit,
		State: state, Code: code, RevealedAt: timePtr(revealed), RefundedAt: timePtr(refunded),
	}
}

func timePtr(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	return &t.Time
}
