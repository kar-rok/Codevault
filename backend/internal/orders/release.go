package orders

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/Trol/Codevault/backend/internal/db"
)

// ReleaseUserKeys puts userID's unrevealed keys back on sale before the demo
// cleanup deletes the user: the keys become refunded and their stock
// available. Revealed keys stay sold, because their codes were shown. Orders
// are kept; the user delete sets their user_id to NULL. No wallet refund: the
// wallet goes with the user. The catalog cache catches up on its own TTL.
func ReleaseUserKeys(ctx context.Context, tx pgx.Tx, userID string) error {
	q := db.New(tx)
	stock, err := q.RefundUnrevealedKeysByUser(ctx, pgtype.Text{String: userID, Valid: true})
	if err != nil || len(stock) == 0 {
		return err
	}
	return q.ReleaseSoldStock(ctx, stock)
}
