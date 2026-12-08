//go:build integration

package orders_test

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"

	"github.com/Trol/Codevault/backend/internal/orders"
)

type paidOrder struct {
	orders.Created
	keys []string
}

func fulfilledOrder(t *testing.T, f fixture, qty int32, account string) paidOrder {
	t.Helper()
	ctx := context.Background()
	lines := []orders.Line{{Slug: witcher, Vendor: "GameNest", Qty: qty}}
	hold, _, err := f.store.Hold(ctx, "", lines)
	if err != nil {
		t.Fatal(err)
	}
	c, err := f.store.CreateOrder(ctx, orders.NewOrder{HoldID: hold, Lines: lines, Method: "stripe", Email: "a@b.c", UserID: account}, flatPrice)
	if err != nil {
		t.Fatal(err)
	}
	if err := f.store.Settle(ctx, c.OrderID, true, false); err != nil {
		t.Fatal(err)
	}
	view, err := f.store.OrderByToken(ctx, c.AccessToken)
	if err != nil {
		t.Fatal(err)
	}
	p := paidOrder{Created: c}
	for _, k := range view.Keys {
		p.keys = append(p.keys, k.ID)
	}
	if len(p.keys) != int(qty) {
		t.Fatalf("keys %d, want %d", len(p.keys), qty)
	}
	return p
}

// addStock adds one fresh witcher/GameNest code so each race round can buy.
func addStock(t *testing.T, f fixture, i int) {
	t.Helper()
	_, err := f.pool.Exec(context.Background(), `
		INSERT INTO key_stock (offer_id, code)
		SELECT o._id, 'RACE-' || $1::text FROM offers o
		JOIN products p ON p._id = o.product_id JOIN vendors v ON v._id = o.vendor_id
		WHERE p.slug = $2 AND v.name = 'GameNest'`, fmt.Sprint(i), witcher)
	if err != nil {
		t.Fatal(err)
	}
}

func TestGetOrderOwnership(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	acct := fulfilledOrder(t, f, 1, "alice")
	guest := fulfilledOrder(t, f, 2, "")

	v, err := f.store.GetOrder(ctx, acct.OrderID, orders.Owner{UserID: "alice"})
	if err != nil {
		t.Fatal(err)
	}
	if v.ID != acct.OrderID || v.Status != "fulfilled" || v.Total != 1070 || len(v.Items) != 1 || len(v.Keys) != 1 {
		t.Fatalf("view %+v", v)
	}
	it := v.Items[0]
	if it.ProductSlug != witcher || it.Vendor != "GameNest" || it.UnitCents != 1000 || it.Qty != 1 || it.ProductName == "" {
		t.Fatalf("item %+v", it)
	}
	denied := []struct {
		id string
		o  orders.Owner
	}{
		{acct.OrderID, orders.Owner{UserID: "bob"}},
		{acct.OrderID, orders.Owner{}},
		{guest.OrderID, orders.Owner{UserID: "alice"}},
		{guest.OrderID, orders.Owner{Token: acct.AccessToken}},
		{guest.OrderID, orders.Owner{OrderID: acct.OrderID}},
		{"o-nope", orders.Owner{UserID: "alice"}},
	}
	for _, d := range denied {
		if _, err := f.store.GetOrder(ctx, d.id, d.o); !errors.Is(err, orders.ErrNotFound) {
			t.Fatalf("GetOrder(%s, %+v) err %v, want ErrNotFound", d.id, d.o, err)
		}
	}
	for _, o := range []orders.Owner{{OrderID: guest.OrderID}, {Token: guest.AccessToken}} {
		v, err := f.store.GetOrder(ctx, guest.OrderID, o)
		if err != nil || len(v.Keys) != 2 {
			t.Fatalf("guest %+v: keys %d err %v", o, len(v.Keys), err)
		}
	}
	if _, err := f.store.OrderByToken(ctx, "wrong"); !errors.Is(err, orders.ErrNotFound) {
		t.Fatalf("err %v, want ErrNotFound", err)
	}
	list, err := f.store.ListOrders(ctx, "alice")
	if err != nil || len(list) != 1 || list[0].ID != acct.OrderID {
		t.Fatalf("list %+v err %v", list, err)
	}
	keys, err := f.store.ListKeys(ctx, "alice")
	if err != nil || len(keys) != 1 || keys[0].ID != acct.keys[0] {
		t.Fatalf("keys %+v err %v", keys, err)
	}
	if _, err := f.store.RevealKey(ctx, guest.keys[0], orders.Owner{UserID: "alice"}); !errors.Is(err, orders.ErrNotFound) {
		t.Fatalf("reveal foreign err %v", err)
	}
	for _, o := range []orders.Owner{{UserID: "alice"}, {UserID: "bob"}, {Token: acct.AccessToken}, {OrderID: acct.OrderID}} {
		if _, err := f.store.ReturnKey(ctx, guest.keys[0], o); !errors.Is(err, orders.ErrNotFound) {
			t.Fatalf("return foreign key as %+v: err %v", o, err)
		}
	}
	if _, err := f.store.ReturnKey(ctx, acct.keys[0], orders.Owner{UserID: "bob"}); !errors.Is(err, orders.ErrNotFound) {
		t.Fatalf("return another user's key err %v", err)
	}
	if _, err := f.store.ReturnKey(ctx, "k-nope", orders.Owner{UserID: "alice"}); !errors.Is(err, orders.ErrNotFound) {
		t.Fatalf("return unknown err %v", err)
	}
}

func TestCodeHiddenUntilReveal(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	p := fulfilledOrder(t, f, 1, "alice")
	owner := orders.Owner{UserID: "alice"}
	v, err := f.store.GetOrder(ctx, p.OrderID, owner)
	if err != nil {
		t.Fatal(err)
	}
	k := v.Keys[0]
	if k.State != "unrevealed" || k.Code != "" || k.RevealedAt != nil || k.UnitCents != 1000 || k.ProductSlug != witcher {
		t.Fatalf("key %+v", k)
	}
	r, err := f.store.RevealKey(ctx, k.ID, owner)
	if err != nil {
		t.Fatal(err)
	}
	if r.State != "revealed" || r.Code == "" || r.RevealedAt == nil {
		t.Fatalf("revealed %+v", r)
	}
	v, err = f.store.GetOrder(ctx, p.OrderID, owner)
	if err != nil || v.Keys[0].Code != r.Code {
		t.Fatalf("after reveal %+v err %v", v.Keys, err)
	}
}

func TestRevealOnce(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	p := fulfilledOrder(t, f, 1, "")
	owner := orders.Owner{Token: p.AccessToken}
	first, err := f.store.RevealKey(ctx, p.keys[0], owner)
	if err != nil {
		t.Fatal(err)
	}
	second, err := f.store.RevealKey(ctx, p.keys[0], owner)
	if err != nil {
		t.Fatal(err)
	}
	if second.Code != first.Code || !second.RevealedAt.Equal(*first.RevealedAt) {
		t.Fatalf("first %+v second %+v", first, second)
	}
}

func TestReturnRefunds(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	p := fulfilledOrder(t, f, 2, "alice")
	if got := countAvailable(t, f.pool, witcher, "GameNest"); got != 3 {
		t.Fatalf("available %d, want 3", got)
	}
	f.inv.slugs = nil
	res, err := f.store.ReturnKey(ctx, p.keys[0], orders.Owner{UserID: "alice"})
	if err != nil {
		t.Fatal(err)
	}
	k := res.Key
	if k.State != "refunded" || k.RefundedAt == nil || k.Code != "" {
		t.Fatalf("returned %+v", k)
	}
	if got := countAvailable(t, f.pool, witcher, "GameNest"); got != 4 {
		t.Fatalf("available %d, want 4", got)
	}
	if len(f.inv.slugs) != 1 || f.inv.slugs[0] != witcher {
		t.Fatalf("invalidated %v", f.inv.slugs)
	}
	fulfilledOrder(t, f, 4, "bob")
}

func TestReturnRevealedConflicts(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	p := fulfilledOrder(t, f, 1, "alice")
	owner := orders.Owner{UserID: "alice"}
	if _, err := f.store.RevealKey(ctx, p.keys[0], owner); err != nil {
		t.Fatal(err)
	}
	if _, err := f.store.ReturnKey(ctx, p.keys[0], owner); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("err %v, want ErrConflict", err)
	}
}

func TestRevealReturnedConflicts(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	p := fulfilledOrder(t, f, 1, "alice")
	owner := orders.Owner{UserID: "alice"}
	if _, err := f.store.ReturnKey(ctx, p.keys[0], owner); err != nil {
		t.Fatal(err)
	}
	if _, err := f.store.RevealKey(ctx, p.keys[0], owner); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("err %v, want ErrConflict", err)
	}
	if _, err := f.store.ReturnKey(ctx, p.keys[0], owner); !errors.Is(err, orders.ErrConflict) {
		t.Fatalf("second return err %v, want ErrConflict", err)
	}
}

func TestRevealReturnRace(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	owner := orders.Owner{UserID: "alice"}
	for i := range 50 {
		addStock(t, f, i)
		p := fulfilledOrder(t, f, 1, "alice")
		var (
			wg   sync.WaitGroup
			errs [2]error
		)
		wg.Add(2)
		go func() { defer wg.Done(); _, errs[0] = f.store.RevealKey(ctx, p.keys[0], owner) }()
		go func() { defer wg.Done(); _, errs[1] = f.store.ReturnKey(ctx, p.keys[0], owner) }()
		wg.Wait()
		ok := 0
		for _, err := range errs {
			switch {
			case err == nil:
				ok++
			case !errors.Is(err, orders.ErrConflict):
				t.Fatalf("iteration %d: %v", i, err)
			}
		}
		if ok != 1 {
			t.Fatalf("iteration %d: %d successes, errs %v", i, ok, errs)
		}
	}
}
