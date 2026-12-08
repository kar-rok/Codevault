package orders

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/Trol/Codevault/backend/internal/db"
)

// IssueSampleOrder sells one key of slug to userID as a fulfilled wallet
// order that moved no money: a demo user's purchase history. It reports
// false, changing nothing, when the product has no free stock. The catalog
// cache catches up on its own TTL.
func IssueSampleOrder(ctx context.Context, tx pgx.Tx, userID, email, slug string, reveal bool) (bool, error) {
	q := db.New(tx)
	stock, err := q.LockFreeStockByProduct(ctx, slug)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	_, tokenHash := newAccessToken()
	order, err := q.InsertOrder(ctx, db.InsertOrderParams{
		PublicID:        newPublicID("o"),
		BuyerEmail:      email,
		UserID:          pgtype.Text{String: userID, Valid: true},
		AccessTokenHash: tokenHash,
		Method:          string(MethodWallet),
		SubtotalCents:   stock.PriceCents,
		TotalCents:      stock.PriceCents,
	})
	if err != nil {
		return false, err
	}
	item, err := q.InsertOrderItem(ctx, db.InsertOrderItemParams{OrderID: order.ID, OfferID: stock.OfferID, Qty: 1, UnitCents: stock.PriceCents})
	if err != nil {
		return false, err
	}
	if err := q.SellStockRow(ctx, stock.ID); err != nil {
		return false, err
	}
	keyID := newPublicID("k")
	if _, err := q.InsertKey(ctx, db.InsertKeyParams{PublicID: keyID, OrderItemID: item, StockID: stock.ID}); err != nil {
		return false, err
	}
	if err := setOrderStatus(ctx, q, order.ID, statusFulfilled, ""); err != nil {
		return false, err
	}
	if reveal {
		if _, err := q.RevealKey(ctx, db.RevealKeyParams{PublicID: keyID, OrderID: order.ID}); err != nil {
			return false, err
		}
	}
	return true, nil
}
