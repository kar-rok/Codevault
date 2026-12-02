package catalog

import (
	"slices"
	"testing"

	"github.com/google/uuid"
)

func offer(name string, rating float64, verified bool, refunds, purchases, price int32) OfferInput {
	return OfferInput{
		VendorID: uuid.NewSHA1(uuid.Nil, []byte(name)), VendorName: name, Rating: rating,
		Verified: verified, Refunds: refunds, Purchases: purchases, PriceCents: price,
	}
}

func names(offers []RankedOffer) []string {
	out := []string{}
	for _, o := range offers {
		out = append(out, o.VendorName)
	}
	return out
}

func TestRankOffers(t *testing.T) {
	product := uuid.New()
	vendorSale := func(o OfferInput, pct int32) []Sale {
		id := o.VendorID
		return []Sale{{VendorID: &id, Kind: Percent, Value: pct}}
	}
	cheapHigh := offer("CheapHigh", 9.9, false, 10, 100, 500) // 10% refunds

	cases := []struct {
		name       string
		offers     []OfferInput
		sales      []Sale
		rec, other []string
	}{
		{
			name: "verified low refund before unverified low refund despite rating",
			offers: []OfferInput{
				offer("Unverified", 9.9, false, 0, 100, 1000),
				offer("Verified", 8.0, true, 1, 100, 1200),
			},
			rec: []string{"Verified", "Unverified"}, other: []string{},
		},
		{
			name: "refund boundary: exactly 2% is low, just over is not",
			offers: []OfferInput{
				offer("AtTwo", 9.0, true, 2, 100, 1000),
				offer("OverTwo", 9.5, true, 201, 10000, 900),
			},
			rec: []string{"AtTwo"}, other: []string{"OverTwo"},
		},
		{
			name:   "zero purchases is not low refund",
			offers: []OfferInput{offer("New", 10, true, 0, 0, 1000)},
			rec:    []string{}, other: []string{"New"},
		},
		{
			name: "rating tie goes to cheaper, then name",
			offers: []OfferInput{
				offer("B", 9.0, true, 0, 100, 1000),
				offer("A", 9.0, true, 0, 100, 1000),
				offer("C", 9.0, true, 0, 100, 900),
			},
			rec: []string{"C", "A", "B"}, other: []string{},
		},
		{
			name: "fourth candidate goes to others",
			offers: []OfferInput{
				offer("R1", 9.9, true, 0, 100, 4000),
				offer("R2", 9.8, true, 0, 100, 3000),
				offer("R3", 9.7, true, 0, 100, 2000),
				offer("R4", 9.6, true, 0, 100, 1000),
				cheapHigh,
			},
			rec: []string{"R1", "R2", "R3"}, other: []string{"CheapHigh", "R4"},
		},
		{
			name: "vendor sale reorders others by final price",
			offers: []OfferInput{
				offer("X", 5, false, 50, 100, 1000),
				offer("Y", 5, false, 50, 100, 1100),
			},
			sales: vendorSale(offer("Y", 0, false, 0, 0, 0), 50),
			rec:   []string{}, other: []string{"Y", "X"},
		},
		{name: "no offers", rec: []string{}, other: []string{}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			rec, other := RankOffers(product, c.offers, c.sales)
			if got := names(rec); !slices.Equal(got, c.rec) {
				t.Errorf("recommended = %v, want %v", got, c.rec)
			}
			if got := names(other); !slices.Equal(got, c.other) {
				t.Errorf("others = %v, want %v", got, c.other)
			}
		})
	}

	t.Run("prices carry the sale", func(t *testing.T) {
		y := offer("Y", 9, true, 0, 100, 1000)
		rec, _ := RankOffers(product, []OfferInput{y}, vendorSale(y, 50))
		if rec[0].Price != (Price{OriginalCents: 1000, FinalCents: 500, DiscountPercent: 50}) {
			t.Errorf("price = %+v", rec[0].Price)
		}
	})
}
