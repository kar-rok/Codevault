//go:build integration

package orders_test

import (
	"context"
	"regexp"
	"testing"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	ordersv1 "github.com/Trol/Codevault/backend/gen/codevault/orders/v1"
	"github.com/Trol/Codevault/backend/internal/testdb"
)

func wantCode(t *testing.T, err error, want codes.Code) {
	t.Helper()
	if got := status.Code(err); got != want {
		t.Errorf("code = %v (%v), want %v", got, err, want)
	}
}

func TestServiceKeyDeliveryFlow(t *testing.T) {
	ctx := context.Background()
	c := testdb.OrdersClient(t, testdb.Pool(t, testdb.Start(t)))
	lines := []*ordersv1.CartLine{{Slug: witcher, Vendor: "GameNest", Qty: 2}}

	hold, err := c.HoldCart(ctx, &ordersv1.HoldCartRequest{Lines: lines})
	if err != nil || len(hold.HoldId) != 14 || len(hold.Shortfalls) != 0 {
		t.Fatalf("hold = %+v, %v", hold, err)
	}
	created, err := c.CreateOrder(ctx, &ordersv1.CreateOrderRequest{
		HoldId: hold.HoldId, Lines: lines, Method: "stripe", Email: "buyer@example.com",
	})
	if err != nil || created.OrderId == "" || len(created.AccessToken) != 43 {
		t.Fatalf("create = %+v, %v", created, err)
	}
	if _, err := c.SettleOrder(ctx, &ordersv1.SettleOrderRequest{OrderId: created.OrderId, Approve: true}); err != nil {
		t.Fatal(err)
	}

	owner := &ordersv1.Owner{Token: created.AccessToken}
	got, err := c.GetOrder(ctx, &ordersv1.GetOrderRequest{OrderId: created.OrderId, Owner: owner})
	if err != nil {
		t.Fatal(err)
	}
	if o := got.Order; o.Status != "fulfilled" || len(o.Items) != 1 || len(o.Keys) != 2 || o.Keys[0].Code != "" || o.TotalCents != o.SubtotalCents+o.FeeCents {
		t.Fatalf("order = %+v", o)
	}
	byToken, err := c.GetOrderByToken(ctx, &ordersv1.GetOrderByTokenRequest{Token: created.AccessToken})
	if err != nil || byToken.Order.Id != created.OrderId {
		t.Fatalf("by token = %+v, %v", byToken, err)
	}
	_, err = c.ListOrders(ctx, &ordersv1.ListOrdersRequest{})
	wantCode(t, err, codes.Unauthenticated)

	revealKey, returnKey := got.Order.Keys[0].Id, got.Order.Keys[1].Id
	revealed, err := c.RevealKey(ctx, &ordersv1.RevealKeyRequest{KeyId: revealKey, Owner: owner})
	if err != nil || revealed.Key.State != "revealed" || revealed.Key.Code == "" || revealed.Key.RevealedAt == nil {
		t.Fatalf("reveal = %+v, %v", revealed, err)
	}
	returned, err := c.ReturnKey(ctx, &ordersv1.ReturnKeyRequest{KeyId: returnKey, Owner: owner})
	if err != nil || returned.Key.State != "refunded" || returned.Key.Code != "" || returned.Key.RefundedAt == nil {
		t.Fatalf("return = %+v, %v", returned, err)
	}
	_, err = c.ListKeys(ctx, &ordersv1.ListKeysRequest{})
	wantCode(t, err, codes.Unauthenticated)
}

func TestSessionUserOrdersAndKeys(t *testing.T) {
	pool := testdb.Pool(t, testdb.Start(t))
	c := testdb.OrdersClient(t, pool)
	alice := testdb.WithSession(context.Background(), testdb.NewSession(t, pool, "alice", time.Hour))
	bob := testdb.WithSession(context.Background(), testdb.NewSession(t, pool, "bob", time.Hour))
	lines := []*ordersv1.CartLine{{Slug: witcher, Vendor: "GameNest", Qty: 2}}

	hold, err := c.HoldCart(alice, &ordersv1.HoldCartRequest{Lines: lines})
	if err != nil {
		t.Fatal(err)
	}
	created, err := c.CreateOrder(alice, &ordersv1.CreateOrderRequest{HoldId: hold.HoldId, Lines: lines, Method: "stripe", Email: "a@b.co"})
	if err != nil || created.OrderId == "" {
		t.Fatalf("create = %+v, %v", created, err)
	}
	if _, err := c.SettleOrder(alice, &ordersv1.SettleOrderRequest{OrderId: created.OrderId, Approve: true}); err != nil {
		t.Fatal(err)
	}

	list, err := c.ListOrders(alice, &ordersv1.ListOrdersRequest{})
	if err != nil || len(list.Orders) != 1 || list.Orders[0].Id != created.OrderId {
		t.Fatalf("alice orders = %+v, %v", list, err)
	}
	keys, err := c.ListKeys(alice, &ordersv1.ListKeysRequest{})
	if err != nil || len(keys.Keys) != 2 {
		t.Fatalf("alice keys = %+v, %v", keys, err)
	}
	theirs, err := c.ListOrders(bob, &ordersv1.ListOrdersRequest{})
	if err != nil || len(theirs.Orders) != 0 {
		t.Fatalf("bob orders = %+v, %v", theirs, err)
	}
	// The session user opens the order without any token.
	got, err := c.GetOrder(alice, &ordersv1.GetOrderRequest{OrderId: created.OrderId, Owner: &ordersv1.Owner{}})
	if err != nil || got.Order.Id != created.OrderId {
		t.Fatalf("get = %+v, %v", got, err)
	}
	_, err = c.GetOrder(bob, &ordersv1.GetOrderRequest{OrderId: created.OrderId, Owner: &ordersv1.Owner{}})
	wantCode(t, err, codes.NotFound)
}

func TestListOrdersWithoutSessionUnauthenticated(t *testing.T) {
	pool := testdb.Pool(t, testdb.Start(t))
	c := testdb.OrdersClient(t, pool)
	expired := testdb.WithSession(context.Background(), testdb.NewSession(t, pool, "alice", -time.Hour))
	for _, ctx := range []context.Context{context.Background(), expired, testdb.WithSession(context.Background(), "unknown")} {
		_, err := c.ListOrders(ctx, &ordersv1.ListOrdersRequest{})
		wantCode(t, err, codes.Unauthenticated)
		_, err = c.ListKeys(ctx, &ordersv1.ListKeysRequest{})
		wantCode(t, err, codes.Unauthenticated)
	}
}

func TestGuestCheckoutWithExpiredTokenStillWorks(t *testing.T) {
	pool := testdb.Pool(t, testdb.Start(t))
	c := testdb.OrdersClient(t, pool)
	ctx := testdb.WithSession(context.Background(), testdb.NewSession(t, pool, "alice", -time.Hour))
	lines := []*ordersv1.CartLine{{Slug: witcher, Vendor: "GameNest", Qty: 1}}
	hold, err := c.HoldCart(ctx, &ordersv1.HoldCartRequest{Lines: lines})
	if err != nil {
		t.Fatal(err)
	}
	created, err := c.CreateOrder(ctx, &ordersv1.CreateOrderRequest{HoldId: hold.HoldId, Lines: lines, Method: "stripe", Email: "g@b.co"})
	if err != nil || created.OrderId == "" {
		t.Fatalf("create = %+v, %v", created, err)
	}
	var userID *string
	if err := pool.QueryRow(context.Background(), `SELECT user_id FROM orders WHERE public_id = $1`, created.OrderId).Scan(&userID); err != nil {
		t.Fatal(err)
	}
	if userID != nil {
		t.Fatalf("guest order user_id = %q, want NULL", *userID)
	}
}

func TestServiceShortfallAndRelease(t *testing.T) {
	ctx := context.Background()
	c := testdb.OrdersClient(t, testdb.Pool(t, testdb.Start(t)))
	line := func(qty int32) []*ordersv1.CartLine {
		return []*ordersv1.CartLine{{Slug: witcher, Vendor: "GameNest", Qty: qty}}
	}
	first, err := c.HoldCart(ctx, &ordersv1.HoldCartRequest{Lines: line(4)})
	if err != nil || len(first.Shortfalls) != 0 {
		t.Fatalf("first = %+v, %v", first, err)
	}
	second, err := c.HoldCart(ctx, &ordersv1.HoldCartRequest{Lines: line(3)})
	if err != nil || len(second.Shortfalls) != 1 || second.Shortfalls[0].Available != 1 || second.Shortfalls[0].Vendor != "GameNest" {
		t.Fatalf("second = %+v, %v", second, err)
	}
	order, err := c.CreateOrder(ctx, &ordersv1.CreateOrderRequest{HoldId: second.HoldId, Lines: line(3), Method: "stripe", Email: "a@b.co"})
	if err != nil || order.OrderId != "" || len(order.Shortfalls) != 1 {
		t.Fatalf("order = %+v, %v", order, err)
	}
	if _, err := c.ReleaseHold(ctx, &ordersv1.ReleaseHoldRequest{HoldId: first.HoldId}); err != nil {
		t.Fatal(err)
	}
	again, err := c.HoldCart(ctx, &ordersv1.HoldCartRequest{HoldId: second.HoldId, Lines: line(3)})
	if err != nil || len(again.Shortfalls) != 0 || again.HoldId != second.HoldId {
		t.Fatalf("again = %+v, %v", again, err)
	}
}

func TestServiceErrorCodes(t *testing.T) {
	ctx := context.Background()
	c := testdb.OrdersClient(t, testdb.Pool(t, testdb.Start(t)))
	lines := []*ordersv1.CartLine{{Slug: witcher, Vendor: "GameNest", Qty: 1}}
	const (
		missingHold  = "h-000000000000"
		missingOrder = "o-000000000000"
		missingKey   = "k-000000000000"
	)

	_, err := c.ReleaseHold(ctx, &ordersv1.ReleaseHoldRequest{HoldId: missingHold})
	wantCode(t, err, codes.NotFound)
	_, err = c.SettleOrder(ctx, &ordersv1.SettleOrderRequest{OrderId: missingOrder, Approve: true})
	wantCode(t, err, codes.NotFound)
	_, err = c.GetOrder(ctx, &ordersv1.GetOrderRequest{OrderId: missingOrder, Owner: &ordersv1.Owner{OrderId: missingOrder}})
	wantCode(t, err, codes.NotFound)
	_, err = c.RevealKey(ctx, &ordersv1.RevealKeyRequest{KeyId: missingKey, Owner: &ordersv1.Owner{OrderId: missingOrder}})
	wantCode(t, err, codes.NotFound)

	_, err = c.HoldCart(ctx, &ordersv1.HoldCartRequest{Lines: []*ordersv1.CartLine{{Slug: witcher, Vendor: "Nobody", Qty: 1}}})
	wantCode(t, err, codes.InvalidArgument)
	_, err = c.HoldCart(ctx, &ordersv1.HoldCartRequest{Lines: append(lines, lines...)})
	wantCode(t, err, codes.InvalidArgument)
	_, err = c.HoldCart(ctx, &ordersv1.HoldCartRequest{Lines: []*ordersv1.CartLine{{Slug: witcher, Vendor: "GameNest", Qty: 11}}})
	wantCode(t, err, codes.InvalidArgument)
	_, err = c.CreateOrder(ctx, &ordersv1.CreateOrderRequest{Lines: lines, Method: "stripe", Email: "not-an-email"})
	wantCode(t, err, codes.InvalidArgument)
	_, err = c.GetOrderByToken(ctx, &ordersv1.GetOrderByTokenRequest{Token: "short"})
	wantCode(t, err, codes.InvalidArgument)
	_, err = c.GetOrder(ctx, &ordersv1.GetOrderRequest{OrderId: missingOrder})
	wantCode(t, err, codes.InvalidArgument)

	created, err := c.CreateOrder(ctx, &ordersv1.CreateOrderRequest{Lines: lines, Method: "stripe", Email: "a@b.co"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.SettleOrder(ctx, &ordersv1.SettleOrderRequest{OrderId: created.OrderId}); err != nil {
		t.Fatal(err)
	}
	_, err = c.SettleOrder(ctx, &ordersv1.SettleOrderRequest{OrderId: created.OrderId, Approve: true})
	wantCode(t, err, codes.FailedPrecondition)
}

func TestServiceErrorMessagesHideInternals(t *testing.T) {
	ctx := context.Background()
	c := testdb.OrdersClient(t, testdb.Pool(t, testdb.Start(t)))
	uuidRe := regexp.MustCompile(`[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}`)
	lines := []*ordersv1.CartLine{{Slug: witcher, Vendor: "GameNest", Qty: 1}}

	created, err := c.CreateOrder(ctx, &ordersv1.CreateOrderRequest{Lines: lines, Method: "stripe", Email: "a@b.co"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.SettleOrder(ctx, &ordersv1.SettleOrderRequest{OrderId: created.OrderId}); err != nil {
		t.Fatal(err)
	}
	_, conflict := c.SettleOrder(ctx, &ordersv1.SettleOrderRequest{OrderId: created.OrderId, Approve: true})
	_, invalid := c.HoldCart(ctx, &ordersv1.HoldCartRequest{Lines: []*ordersv1.CartLine{{Slug: witcher, Vendor: "Nobody", Qty: 1}}})
	_, missing := c.ReleaseHold(ctx, &ordersv1.ReleaseHoldRequest{HoldId: "h-000000000000"})
	for _, tc := range []struct {
		err  error
		code codes.Code
		msg  string
	}{
		{conflict, codes.FailedPrecondition, "conflict"},
		{invalid, codes.InvalidArgument, "invalid argument"},
		{missing, codes.NotFound, "not found"},
	} {
		st := status.Convert(tc.err)
		if st.Code() != tc.code || st.Message() != tc.msg || uuidRe.MatchString(st.Message()) {
			t.Errorf("got %v %q, want %v %q", st.Code(), st.Message(), tc.code, tc.msg)
		}
	}
}
