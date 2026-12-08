package orders

import (
	"context"

	"github.com/Trol/Codevault/backend/internal/db"
)

// ListBoughtTogether ranks the products bought in the same fulfilled orders
// as slugs, most shared orders first, leaving slugs themselves out.
func (s *Store) ListBoughtTogether(ctx context.Context, slugs []string, limit int32) ([]string, error) {
	return db.New(s.pool).ListBoughtTogether(ctx, db.ListBoughtTogetherParams{Slugs: slugs, RowLimit: limit})
}
