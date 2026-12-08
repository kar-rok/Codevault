//go:build integration

package orders_test

import (
	"context"
	"slices"
	"testing"

	"github.com/Trol/Codevault/backend/internal/orders"
)

const eldenRing = "elden-ring-pc-steam-key-global"

func ordered(t *testing.T, f fixture, fulfil bool, slugs ...string) {
	t.Helper()
	ctx := context.Background()
	vendors := map[string]string{witcher: "GameNest", celeste: "GameNest", eldenRing: "PixelVault"}
	var lines []orders.Line
	for _, s := range slugs {
		lines = append(lines, orders.Line{Slug: s, Vendor: vendors[s], Qty: 1})
	}
	hold, _, err := f.store.Hold(ctx, "", lines)
	if err != nil {
		t.Fatal(err)
	}
	c, err := f.store.CreateOrder(ctx, orders.NewOrder{HoldID: hold, Lines: lines, Method: "bank-seb", Email: "a@b.c"}, flatPrice)
	if err != nil || c.OrderID == "" {
		t.Fatalf("create %+v, %v", c, err)
	}
	if fulfil {
		if err := f.store.Settle(ctx, c.OrderID, true, false); err != nil {
			t.Fatal(err)
		}
	}
}

func TestListBoughtTogether(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	ordered(t, f, true, witcher, celeste)
	ordered(t, f, true, witcher, eldenRing)
	ordered(t, f, true, witcher, celeste)
	// Not fulfilled: must not count.
	ordered(t, f, false, celeste, eldenRing)
	ordered(t, f, false, celeste, eldenRing)

	got, err := f.store.ListBoughtTogether(ctx, []string{witcher}, 10)
	if err != nil || !slices.Equal(got, []string{celeste, eldenRing}) {
		t.Fatalf("for witcher = %v, %v", got, err)
	}
	got, err = f.store.ListBoughtTogether(ctx, []string{witcher}, 1)
	if err != nil || !slices.Equal(got, []string{celeste}) {
		t.Fatalf("limit 1 = %v, %v", got, err)
	}
	got, err = f.store.ListBoughtTogether(ctx, []string{witcher, celeste}, 10)
	if err != nil || !slices.Equal(got, []string{eldenRing}) {
		t.Fatalf("inputs excluded = %v, %v", got, err)
	}
	got, err = f.store.ListBoughtTogether(ctx, []string{celeste}, 10)
	if err != nil || !slices.Equal(got, []string{witcher}) {
		t.Fatalf("for celeste = %v, %v", got, err)
	}
}
