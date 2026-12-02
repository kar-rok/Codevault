package catalog

import (
	"testing"

	"github.com/google/uuid"
)

func TestBestPrice(t *testing.T) {
	product := uuid.New()
	vendor := uuid.New()
	other := uuid.New()

	tests := []struct {
		name  string
		price int32
		sales []Sale
		want  Price
	}{
		{"no sales", 1000, nil, Price{1000, 1000, 0}},
		{"percent", 1018, []Sale{{Kind: Percent, Value: 15}}, Price{1018, 865, 15}},
		{"percent rounds half up", 1002, []Sale{{Kind: Percent, Value: 25}}, Price{1002, 752, 25}},
		{"amount off floors at zero", 300, []Sale{{Kind: AmountOff, Value: 500}}, Price{300, 0, 100}},
		{"best of several", 1000, []Sale{{Kind: Percent, Value: 10}, {Kind: AmountOff, Value: 200}}, Price{1000, 800, 20}},
		{"other vendor ignored", 1000, []Sale{{Kind: Percent, Value: 50, VendorID: &other}}, Price{1000, 1000, 0}},
		{"own vendor applied", 1000, []Sale{{Kind: Percent, Value: 50, VendorID: &vendor}}, Price{1000, 500, 50}},
		{"item scoped, not listed", 1000, []Sale{{Kind: Percent, Value: 50, ProductIDs: []uuid.UUID{other}}}, Price{1000, 1000, 0}},
		{"item scoped, listed", 1000, []Sale{{Kind: Percent, Value: 50, ProductIDs: []uuid.UUID{other, product}}}, Price{1000, 500, 50}},
		{"free product", 0, []Sale{{Kind: Percent, Value: 50}}, Price{0, 0, 0}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := BestPrice(product, vendor, tt.price, tt.sales); got != tt.want {
				t.Errorf("BestPrice() = %+v, want %+v", got, tt.want)
			}
		})
	}
}
