package catalog

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/Trol/Codevault/backend/internal/orders"
)

// UnitPrices returns the final unit cents (best active global sale applied) of
// each line's offer, in order. An unknown product or vendor wraps orders.ErrInvalid.
func (s *Service) UnitPrices(ctx context.Context, lines []orders.Line) ([]int32, error) {
	pricer, err := s.pricer(ctx, "")
	if err != nil {
		return nil, err
	}
	out := make([]int32, 0, len(lines))
	for _, l := range lines {
		cents, err := s.unitPrice(ctx, pricer, l)
		if err != nil {
			return nil, err
		}
		out = append(out, cents)
	}
	return out, nil
}

func (s *Service) unitPrice(ctx context.Context, pricer *pricer, l orders.Line) (int32, error) {
	page, err := s.store.ProductPage(ctx, l.Slug)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, fmt.Errorf("%w: unknown product %s", orders.ErrInvalid, l.Slug)
	}
	if err != nil {
		return 0, err
	}
	for _, o := range page.Offers {
		if o.VendorName == l.Vendor {
			return BestPrice(page.Product.ID, o.VendorID, o.PriceCents, pricer.sales).FinalCents, nil
		}
	}
	return 0, fmt.Errorf("%w: unknown offer %s/%s", orders.ErrInvalid, l.Slug, l.Vendor)
}
