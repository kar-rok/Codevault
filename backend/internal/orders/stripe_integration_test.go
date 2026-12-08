//go:build integration

package orders_test

import (
	"context"
	"database/sql"
	"strings"
	"testing"

	"github.com/pressly/goose/v3"
	"google.golang.org/grpc/codes"

	dbfiles "github.com/Trol/Codevault/backend/db"
	ordersv1 "github.com/Trol/Codevault/backend/gen/codevault/orders/v1"
	"github.com/Trol/Codevault/backend/internal/testdb"
)

func TestCreateOrderRefusesRemovedMethods(t *testing.T) {
	ctx := context.Background()
	c := testdb.OrdersClient(t, testdb.Pool(t, testdb.Start(t)))
	lines := []*ordersv1.CartLine{{Slug: witcher, Vendor: "GameNest", Qty: 1}}
	for _, m := range []string{"card", "crypto", "paypal", "apple", "google"} {
		_, err := c.CreateOrder(ctx, &ordersv1.CreateOrderRequest{Lines: lines, Method: m, Email: "a@b.co"})
		wantCode(t, err, codes.InvalidArgument)
	}
	for _, m := range []string{"stripe", "wallet", "bank-swedbank", "bank-seb", "bank-luminor"} {
		if _, err := c.CreateOrder(ctx, &ordersv1.CreateOrderRequest{Lines: lines, Method: m, Email: "a@b.co"}); err != nil {
			t.Errorf("method %s: %v", m, err)
		}
	}
}

func TestMigration0009DownRestoresStatusCheck(t *testing.T) {
	ctx := context.Background()
	dsn := testdb.StartEmpty(t)
	sqlDB, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer sqlDB.Close()
	provider, err := goose.NewProvider(goose.DialectPostgres, sqlDB, dbfiles.Migrations)
	if err != nil {
		t.Fatal(err)
	}
	statusCheck := func() string {
		t.Helper()
		var def string
		if err := sqlDB.QueryRowContext(ctx, `SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'orders_status_check'`).Scan(&def); err != nil {
			t.Fatal(err)
		}
		return def
	}
	if _, err := provider.UpTo(ctx, 9); err != nil {
		t.Fatal(err)
	}
	if def := statusCheck(); !strings.Contains(def, "paid_unfulfilled") {
		t.Fatalf("up: %s", def)
	}
	if _, err := provider.DownTo(ctx, 8); err != nil {
		t.Fatal(err)
	}
	if def := statusCheck(); strings.Contains(def, "paid_unfulfilled") || !strings.Contains(def, "declined") {
		t.Fatalf("down: %s", def)
	}
	var stripeEvents *string
	if err := sqlDB.QueryRowContext(ctx, `SELECT to_regclass('stripe_events')::text`).Scan(&stripeEvents); err != nil || stripeEvents != nil {
		t.Fatalf("stripe_events after down = %v, %v", stripeEvents, err)
	}
}
