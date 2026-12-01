// Package catalog serves storefront catalog data: pricing, regions and the gRPC service.
package catalog

import (
	"slices"

	"github.com/google/uuid"
)

// DiscountKind is how a sale reduces the price.
type DiscountKind int

const (
	// Percent takes Value percent off.
	Percent DiscountKind = iota
	// AmountOff takes Value cents off.
	AmountOff
)

// Sale is an active global sale. A nil SellerID or empty ProductIDs means "any".
type Sale struct {
	SellerID   *uuid.UUID
	Kind       DiscountKind
	Value      int32
	ProductIDs []uuid.UUID
}

// Price is what a product card shows, in EUR cents.
type Price struct {
	OriginalCents   int32
	FinalCents      int32
	DiscountPercent int32
}

// BestPrice applies the cheapest of the sales that cover the product.
func BestPrice(productID, sellerID uuid.UUID, priceCents int32, sales []Sale) Price {
	final := priceCents
	for _, s := range sales {
		if s.SellerID != nil && *s.SellerID != sellerID {
			continue
		}
		if len(s.ProductIDs) > 0 && !slices.Contains(s.ProductIDs, productID) {
			continue
		}
		final = min(final, apply(priceCents, s))
	}
	return Price{OriginalCents: priceCents, FinalCents: final, DiscountPercent: percentOff(priceCents, final)}
}

func apply(price int32, s Sale) int32 {
	if s.Kind == Percent {
		// Half-up rounding in integer math: (p*(100-v) + 50) / 100.
		return int32((int64(price)*int64(100-s.Value) + 50) / 100)
	}
	return max(0, price-s.Value)
}

func percentOff(original, final int32) int32 {
	if original == 0 {
		return 0
	}
	return int32((int64(original-final)*100 + int64(original)/2) / int64(original))
}
