package cart

import (
	"slices"
	"testing"
)

func TestNormaliseMergesDuplicatesAndCapsQty(t *testing.T) {
	got := normalise([]Line{
		{Slug: "a", Vendor: "V", Qty: 7},
		{Slug: "b", Vendor: "V", Qty: 1},
		{Slug: "a", Vendor: "V", Qty: 6},
		{Slug: "a", Vendor: "W", Qty: 2},
	})
	want := []Line{{Slug: "a", Vendor: "V", Qty: 10}, {Slug: "b", Vendor: "V", Qty: 1}, {Slug: "a", Vendor: "W", Qty: 2}}
	if !slices.Equal(got, want) {
		t.Fatalf("normalise = %+v, want %+v", got, want)
	}
}
