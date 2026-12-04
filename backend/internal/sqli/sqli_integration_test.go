//go:build integration

// Package sqli is the SQL-injection e2e suite: every database-facing input is
// fed hostile payloads through the real gRPC server against a real Postgres.
// It runs with and without the Redis cache. New inputs: add an entry to inputs.
package sqli_test

import (
	"context"
	"slices"
	"strings"
	"testing"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	authv1 "github.com/Trol/Codevault/backend/gen/codevault/auth/v1"
	catalogv1 "github.com/Trol/Codevault/backend/gen/codevault/catalog/v1"
	ordersv1 "github.com/Trol/Codevault/backend/gen/codevault/orders/v1"
	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/testdb"
	"github.com/Trol/Codevault/backend/internal/testredis"
)

var payloads = []string{
	"' OR '1'='1",
	"' OR 1=1 --",
	"x'; DROP TABLE products; --",
	"games' --",
	"games'; DELETE FROM sales; --",
	"%' UNION SELECT slug_id FROM products --",
	"%",
	"_",
	"games’ OR ‘1’=‘1",
	"games\x00",
	"1;SELECT pg_sleep(5)",
	"$1",
	"games\\",
	strings.Repeat("a'", 200),
	"LT' OR '1'='1",
	"L'",
	// Slugs also become Redis keys in the cached service.
	"games*",
	"games\r\nFLUSHALL",
	"games:v2",
	"../games",
}

type clients struct {
	catalog catalogv1.CatalogServiceClient
	orders  ordersv1.OrdersServiceClient
	auth    authv1.AuthStoreServiceClient
}

type input struct {
	name string
	// acceptedOK lists payloads that are legitimate values of the field.
	acceptedOK []string
	call       func(ctx context.Context, c clients, payload string) error
}

var inputs = []input{
	{"ListCategoryProducts.slug", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.catalog.ListCategoryProducts(ctx, &catalogv1.ListCategoryProductsRequest{Slug: p, ViewerCountry: "LT"})
		return err
	}},
	{"ListCategoryProducts.viewer_country", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.catalog.ListCategoryProducts(ctx, &catalogv1.ListCategoryProductsRequest{Slug: "games", ViewerCountry: p})
		return err
	}},
	{"GetProduct.slug", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.catalog.GetProduct(ctx, &catalogv1.GetProductRequest{Slug: p, ViewerCountry: "LT"})
		return err
	}},
	{"GetProduct.viewer_country", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.catalog.GetProduct(ctx, &catalogv1.GetProductRequest{Slug: "minecraft-key-europe", ViewerCountry: p})
		return err
	}},
	{"ListProducts.viewer_country", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.catalog.ListProducts(ctx, &catalogv1.ListProductsRequest{ViewerCountry: p})
		return err
	}},
	{"GetLanding.viewer_country", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.catalog.GetLanding(ctx, &catalogv1.GetLandingRequest{ViewerCountry: p})
		return err
	}},

	{"HoldCart.hold_id", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.orders.HoldCart(ctx, &ordersv1.HoldCartRequest{HoldId: p})
		return err
	}},
	{"HoldCart.lines.slug", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.orders.HoldCart(ctx, &ordersv1.HoldCartRequest{Lines: []*ordersv1.CartLine{{Slug: p, Vendor: "GameNest", Qty: 1}}})
		return err
	}},
	{"HoldCart.lines.vendor", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.orders.HoldCart(ctx, &ordersv1.HoldCartRequest{Lines: []*ordersv1.CartLine{{Slug: witcher, Vendor: p, Qty: 1}}})
		return err
	}},
	{"ReleaseHold.hold_id", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.orders.ReleaseHold(ctx, &ordersv1.ReleaseHoldRequest{HoldId: p})
		return err
	}},
	{"CreateOrder.hold_id", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.orders.CreateOrder(ctx, validOrder(func(r *ordersv1.CreateOrderRequest) { r.HoldId = p }))
		return err
	}},
	{"CreateOrder.lines.slug", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.orders.CreateOrder(ctx, validOrder(func(r *ordersv1.CreateOrderRequest) { r.Lines[0].Slug = p }))
		return err
	}},
	{"CreateOrder.lines.vendor", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.orders.CreateOrder(ctx, validOrder(func(r *ordersv1.CreateOrderRequest) { r.Lines[0].Vendor = p }))
		return err
	}},
	{"CreateOrder.method", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.orders.CreateOrder(ctx, validOrder(func(r *ordersv1.CreateOrderRequest) { r.Method = p }))
		return err
	}},
	{"CreateOrder.email", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.orders.CreateOrder(ctx, validOrder(func(r *ordersv1.CreateOrderRequest) { r.Email = p }))
		return err
	}},
	{"SettleOrder.order_id", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.orders.SettleOrder(ctx, &ordersv1.SettleOrderRequest{OrderId: p, Approve: true})
		return err
	}},
	{"GetOrder.order_id", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.orders.GetOrder(ctx, &ordersv1.GetOrderRequest{OrderId: p, Owner: &ordersv1.Owner{OrderId: "o-000000000000"}})
		return err
	}},
	{"GetOrder.owner.order_id", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.orders.GetOrder(ctx, &ordersv1.GetOrderRequest{OrderId: "o-000000000000", Owner: &ordersv1.Owner{OrderId: p}})
		return err
	}},
	{"GetOrder.owner.token", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.orders.GetOrder(ctx, &ordersv1.GetOrderRequest{OrderId: "o-000000000000", Owner: &ordersv1.Owner{Token: p}})
		return err
	}},
	{"GetOrderByToken.token", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.orders.GetOrderByToken(ctx, &ordersv1.GetOrderByTokenRequest{Token: p})
		return err
	}},
	{"RevealKey.key_id", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.orders.RevealKey(ctx, &ordersv1.RevealKeyRequest{KeyId: p, Owner: &ordersv1.Owner{OrderId: "o-000000000000"}})
		return err
	}},
	{"ReturnKey.key_id", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.orders.ReturnKey(ctx, &ordersv1.ReturnKeyRequest{KeyId: p, Owner: &ordersv1.Owner{OrderId: "o-000000000000"}})
		return err
	}},

	// Auth store: each string input on a lookup or an update of a missing row,
	// so a well-formed payload finds nothing and no row is written.
	{"GetUser.id", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.auth.GetUser(ctx, &authv1.GetUserRequest{Key: &authv1.GetUserRequest_Id{Id: p}})
		return err
	}},
	{"GetUser.email", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.auth.GetUser(ctx, &authv1.GetUserRequest{Key: &authv1.GetUserRequest_Email{Email: p}})
		return err
	}},
	{"GetUser.email.local", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.auth.GetUser(ctx, &authv1.GetUserRequest{Key: &authv1.GetUserRequest_Email{Email: p + "@example.com"}})
		return err
	}},
	{"UpdateUser.name", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.auth.UpdateUser(ctx, &authv1.UpdateUserRequest{Id: "missing", Name: &p})
		return err
	}},
	{"GetSessionByToken.token", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.auth.GetSessionByToken(ctx, &authv1.GetSessionByTokenRequest{Token: p})
		return err
	}},
	{"ListSessions.user_id", []string{"_"}, func(ctx context.Context, c clients, p string) error {
		_, err := c.auth.ListSessions(ctx, &authv1.ListSessionsRequest{UserId: p})
		return err
	}},
	{"UpdateSession.user_agent", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.auth.UpdateSession(ctx, &authv1.UpdateSessionRequest{Token: "missing", UserAgent: &p})
		return err
	}},
	{"UpdateSession.ip_address", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.auth.UpdateSession(ctx, &authv1.UpdateSessionRequest{Token: "missing", IpAddress: &p})
		return err
	}},
	{"GetVerification.identifier", nil, func(ctx context.Context, c clients, p string) error {
		_, err := c.auth.GetVerification(ctx, &authv1.GetVerificationRequest{Identifier: p})
		return err
	}},
	{"ListAccounts.user_id", []string{"_"}, func(ctx context.Context, c clients, p string) error {
		_, err := c.auth.ListAccounts(ctx, &authv1.ListAccountsRequest{UserId: p})
		return err
	}},
}

const witcher = "the-witcher-3-pc-steam-key-north-america"

// validOrder is a well-formed request that tweak makes hostile in one field.
func validOrder(tweak func(*ordersv1.CreateOrderRequest)) *ordersv1.CreateOrderRequest {
	req := &ordersv1.CreateOrderRequest{
		Lines:  []*ordersv1.CartLine{{Slug: witcher, Vendor: "GameNest", Qty: 1}},
		Method: "card", Email: "buyer@example.com",
	}
	tweak(req)
	return req
}

func TestSQLInjection(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	rdb := testredis.Start(t)
	orders := testdb.OrdersClient(t, pool)
	auth := testdb.AuthStoreClient(t, pool)
	all := map[string]clients{
		"plain":  {testdb.CatalogClient(t, pool), orders, auth},
		"cached": {testdb.CachedCatalogClient(t, pool, rdb, time.Now), orders, auth},
	}
	q := db.New(pool)

	before, err := q.CountAllTables(ctx)
	if err != nil {
		t.Fatal(err)
	}
	// Control: a valid request fills the cache, so the key check below means something.
	if _, err := all["cached"].catalog.ListCategoryProducts(ctx, &catalogv1.ListCategoryProductsRequest{Slug: "games", ViewerCountry: "LT"}); err != nil {
		t.Fatal(err)
	}
	for name, client := range all {
		for _, in := range inputs {
			for _, p := range payloads {
				err := in.call(ctx, client, p)
				code := status.Code(err)
				if code == codes.OK && slices.Contains(in.acceptedOK, p) {
					continue
				}
				if code != codes.InvalidArgument && code != codes.NotFound {
					t.Errorf("%s %s %q: code = %v, want InvalidArgument or NotFound", name, in.name, p, code)
				}
			}
		}
	}
	after, err := q.CountAllTables(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if before != after {
		t.Errorf("row counts changed: before %+v after %+v", before, after)
	}
	// Only well-formed slugs may reach the cache; it must still hold data.
	time.Sleep(100 * time.Millisecond) // cache writes are asynchronous
	keys, err := rdb.Keys(ctx, "*").Result()
	if err != nil {
		t.Fatal(err)
	}
	if len(keys) == 0 {
		t.Error("cached client wrote no keys; suite did not exercise the cache")
	}
	for _, k := range keys {
		if !strings.HasPrefix(k, "catalog:v3:") || strings.ContainsAny(strings.TrimPrefix(strings.TrimPrefix(k, "catalog:v3:category:"), "catalog:v3:product:"), "*\r\n'.%/") {
			t.Errorf("unexpected redis key %q", k)
		}
	}
}
