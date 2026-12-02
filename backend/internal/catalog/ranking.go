package catalog

import (
	"cmp"
	"slices"

	"github.com/google/uuid"
)

// recommendedMax is how many offers the Recommended block shows.
const recommendedMax = 3

// OfferInput is one vendor's offer with the vendor stats ranking needs.
type OfferInput struct {
	VendorID   uuid.UUID
	VendorName string
	Rating     float64
	Verified   bool
	Refunds    int32
	Purchases  int32
	PriceCents int32
}

// RankedOffer is an offer priced for this request.
type RankedOffer struct {
	VendorID   uuid.UUID
	VendorName string
	Rating     float64
	Verified   bool
	Price      Price
}

// lowRefund: at most 2% of purchases refunded. No purchases yet is unproven.
func lowRefund(o OfferInput) bool {
	return o.Purchases > 0 && int64(o.Refunds)*100 <= int64(o.Purchases)*2
}

// RankOffers prices offers with the active sales and splits them:
// recommended = low-refund vendors, verified first, each group by rating
// (top 3); others = the rest, cheapest first.
func RankOffers(productID uuid.UUID, offers []OfferInput, sales []Sale) (recommended, others []RankedOffer) {
	type scored struct {
		in    OfferInput
		price Price
	}
	var cands, rest []scored
	for _, o := range offers {
		s := scored{o, BestPrice(productID, o.VendorID, o.PriceCents, sales)}
		if lowRefund(o) {
			cands = append(cands, s)
		} else {
			rest = append(rest, s)
		}
	}
	slices.SortFunc(cands, func(a, b scored) int {
		if a.in.Verified != b.in.Verified {
			if a.in.Verified {
				return -1
			}
			return 1
		}
		return cmp.Or(
			cmp.Compare(b.in.Rating, a.in.Rating),
			cmp.Compare(a.price.FinalCents, b.price.FinalCents),
			cmp.Compare(a.in.VendorName, b.in.VendorName),
		)
	})
	if len(cands) > recommendedMax {
		rest = append(rest, cands[recommendedMax:]...)
		cands = cands[:recommendedMax]
	}
	slices.SortFunc(rest, func(a, b scored) int {
		return cmp.Or(
			cmp.Compare(a.price.FinalCents, b.price.FinalCents),
			cmp.Compare(b.in.Rating, a.in.Rating),
			cmp.Compare(a.in.VendorName, b.in.VendorName),
		)
	})
	rank := func(in []scored) []RankedOffer {
		out := make([]RankedOffer, 0, len(in))
		for _, s := range in {
			out = append(out, RankedOffer{VendorID: s.in.VendorID, VendorName: s.in.VendorName, Rating: s.in.Rating, Verified: s.in.Verified, Price: s.price})
		}
		return out
	}
	return rank(cands), rank(rest)
}
