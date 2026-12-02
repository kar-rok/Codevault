//go:build integration

// Package testdb starts a throwaway Postgres with the schema and seed loaded,
// and gRPC clients in front of it. Integration tests only.
package testdb

import (
	"context"
	"database/sql"
	"net"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib" // goose needs database/sql
	"github.com/pressly/goose/v3"
	"github.com/redis/go-redis/v9"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/test/bufconn"

	dbfiles "github.com/Trol/Codevault/backend/db"
	catalogv1 "github.com/Trol/Codevault/backend/gen/codevault/catalog/v1"
	ordersv1 "github.com/Trol/Codevault/backend/gen/codevault/orders/v1"
	"github.com/Trol/Codevault/backend/internal/catalog"
	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/orders"
	"github.com/Trol/Codevault/backend/internal/random"
	"github.com/Trol/Codevault/backend/internal/server"
)

// StartEmpty runs a fresh, unmigrated Postgres and returns its DSN.
func StartEmpty(t *testing.T) string {
	t.Helper()
	ctx := context.Background()
	ctr, err := tcpostgres.Run(ctx, "postgres:18",
		tcpostgres.WithDatabase("codevault"), tcpostgres.WithUsername("codevault"), tcpostgres.WithPassword("codevault"),
		tcpostgres.BasicWaitStrategies())
	if err != nil {
		t.Fatalf("start postgres: %v", err)
	}
	t.Cleanup(func() { _ = ctr.Terminate(context.Background()) })
	dsn, err := ctr.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		t.Fatalf("dsn: %v", err)
	}
	return dsn
}

// Start runs Postgres, migrates up/down/up, loads the seed and returns a DSN.
func Start(t *testing.T) string {
	t.Helper()
	dsn := StartEmpty(t)

	sqlDB, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	defer sqlDB.Close()
	provider, err := goose.NewProvider(goose.DialectPostgres, sqlDB, dbfiles.Migrations)
	if err != nil {
		t.Fatalf("goose: %v", err)
	}
	ctx := context.Background()
	if _, err := provider.Up(ctx); err != nil {
		t.Fatalf("migrate up: %v", err)
	}
	if _, err := provider.DownTo(ctx, 0); err != nil {
		t.Fatalf("migrate down: %v", err)
	}
	if _, err := provider.Up(ctx); err != nil {
		t.Fatalf("migrate up: %v", err)
	}
	Seed(t, dsn)
	return dsn
}

// Seed (re)loads seed.sql.
func Seed(t *testing.T, dsn string) {
	t.Helper()
	pool := Pool(t, dsn)
	if _, err := pool.Exec(context.Background(), dbfiles.Seed); err != nil {
		t.Fatalf("seed: %v", err)
	}
}

// Pool opens a pool closed at test end.
func Pool(t *testing.T, dsn string) *pgxpool.Pool {
	t.Helper()
	pool, err := pgxpool.New(context.Background(), dsn)
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	t.Cleanup(pool.Close)
	return pool
}

// CatalogClient serves the real gRPC server (with validation) over bufconn.
func CatalogClient(t *testing.T, pool *pgxpool.Pool) catalogv1.CatalogServiceClient {
	t.Helper()
	return CatalogClientAt(t, pool, time.Now)
}

// CatalogClientAt is CatalogClient with an injected clock.
func CatalogClientAt(t *testing.T, pool *pgxpool.Pool, now func() time.Time) catalogv1.CatalogServiceClient {
	t.Helper()
	return Serve(t, catalog.NewService(catalog.NewPGStore(db.New(pool), now), now))
}

// CachedCatalogClient is CatalogClientAt with the Redis cache in front.
func CachedCatalogClient(t *testing.T, pool *pgxpool.Pool, rdb *redis.Client, now func() time.Time) catalogv1.CatalogServiceClient {
	t.Helper()
	store := catalog.NewCachedStore(catalog.NewPGStore(db.New(pool), now), rdb, catalog.DefaultCacheTTL)
	return Serve(t, catalog.NewService(store, now))
}

// Serve runs svc behind the real gRPC server over bufconn and returns a client.
func Serve(t *testing.T, svc *catalog.Service) catalogv1.CatalogServiceClient {
	t.Helper()
	return catalogv1.NewCatalogServiceClient(dial(t, server.Options{Catalog: svc}))
}

// noInvalidation is the orders Invalidator when no cache is involved.
type noInvalidation struct{}

func (noInvalidation) InvalidateProducts(context.Context, []string) error { return nil }

// OrdersClient serves the real orders service (priced by the catalog) over bufconn.
func OrdersClient(t *testing.T, pool *pgxpool.Pool) ordersv1.OrdersServiceClient {
	t.Helper()
	now := time.Now
	catalogSvc := catalog.NewService(catalog.NewPGStore(db.New(pool), now), now)
	svc := orders.NewService(orders.NewStore(pool, now, noInvalidation{}), catalogSvc.UnitPrices)
	return ordersv1.NewOrdersServiceClient(dial(t, server.Options{Orders: svc}))
}

func dial(t *testing.T, opts server.Options) *grpc.ClientConn {
	t.Helper()
	srv, err := server.New(random.Uniform, opts)
	if err != nil {
		t.Fatalf("server: %v", err)
	}
	lis := bufconn.Listen(1 << 20)
	go func() { _ = srv.Serve(lis) }()
	t.Cleanup(srv.Stop)
	conn, err := grpc.NewClient("passthrough:///bufnet",
		grpc.WithContextDialer(func(ctx context.Context, _ string) (net.Conn, error) { return lis.DialContext(ctx) }),
		grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		t.Fatalf("client: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	return conn
}
