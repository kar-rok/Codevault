package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"github.com/Trol/Codevault/backend/internal/bootstrap"
	"github.com/Trol/Codevault/backend/internal/catalog"
	"github.com/Trol/Codevault/backend/internal/clientauth"
	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/orders"
	"github.com/Trol/Codevault/backend/internal/random"
	"github.com/Trol/Codevault/backend/internal/server"
)

const defaultAddr = ":50051"

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		return errors.New("DATABASE_URL is not set")
	}
	auth, err := clientauth.FromEnv(os.Getenv("APP_ENV"), os.Getenv("CLIENT_KEYS"))
	if err != nil {
		return fmt.Errorf("client auth: %w", err)
	}
	if auth == nil {
		log.Print("client auth: off")
	} else {
		log.Printf("client auth: on (%d clients)", auth.Clients())
	}

	err = bootstrap.Run(context.Background(), dsn, bootstrap.Options{
		WaitTimeout: 60 * time.Second,
		Seed:        os.Getenv("SEED_ON_FIRST_RUN") != "false",
	})
	if err != nil {
		return fmt.Errorf("bootstrap: %w", err)
	}

	pool, err := openPool(context.Background(), dsn)
	if err != nil {
		return fmt.Errorf("connect database: %w", err)
	}
	defer pool.Close()

	store, inv, closeStore, err := catalogStore(db.New(pool))
	if err != nil {
		return err
	}
	defer closeStore()
	catalogSvc := catalog.NewService(store, time.Now)
	// Checkout prices skip the cache: an order is always priced from Postgres.
	pricing := catalog.NewService(catalog.NewPGStore(db.New(pool), time.Now), time.Now)
	ordersSvc := orders.NewService(orders.NewStore(pool, time.Now, inv), pricing.UnitPrices)

	srv, err := server.New(random.Uniform, server.Options{
		Reflection: isDevelopment(),
		Catalog:    catalogSvc,
		Orders:     ordersSvc,
		Auth:       auth,
	})
	if err != nil {
		return err
	}
	lis, err := net.Listen("tcp", listenAddr())
	if err != nil {
		return err
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		<-ctx.Done()
		srv.GracefulStop()
	}()

	log.Printf("grpc server listening on %s", lis.Addr())
	return srv.Serve(lis)
}

// openPool connects to Postgres, capping connections at DB_MAX_CONNS when set.
func openPool(ctx context.Context, dsn string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, fmt.Errorf("parse DATABASE_URL: %w", err)
	}
	if v := os.Getenv("DB_MAX_CONNS"); v != "" {
		n, err := strconv.ParseInt(v, 10, 32)
		if err != nil || n < 1 {
			return nil, fmt.Errorf("DB_MAX_CONNS must be a positive integer, got %q", v)
		}
		cfg.MaxConns = int32(n)
	}
	return pgxpool.NewWithConfig(ctx, cfg)
}

// noInvalidation is the orders invalidator when no cache is configured.
type noInvalidation struct{}

func (noInvalidation) InvalidateProducts(context.Context, []string) error { return nil }

// catalogStore puts Redis in front of Postgres when REDIS_URL is set. The
// returned invalidator drops cached products whose stock changed.
func catalogStore(q *db.Queries) (catalog.Store, orders.Invalidator, func(), error) {
	pg := catalog.NewPGStore(q, time.Now)
	url := os.Getenv("REDIS_URL")
	if url == "" {
		log.Print("catalog cache: disabled (REDIS_URL unset)")
		return pg, noInvalidation{}, func() {}, nil
	}
	opts, err := redis.ParseURL(url)
	if err != nil {
		return nil, nil, nil, fmt.Errorf("parse REDIS_URL: %w", err)
	}
	rdb := redis.NewClient(catalog.RedisOptions(opts, catalog.DefaultCacheTTL))
	log.Printf("catalog cache: redis at %s", opts.Addr)
	cached := catalog.NewCachedStore(pg, rdb, catalog.DefaultCacheTTL)
	return cached, cached, func() { _ = rdb.Close() }, nil
}

func listenAddr() string {
	if addr := os.Getenv("GRPC_ADDR"); addr != "" {
		return addr
	}
	return defaultAddr
}

func isDevelopment() bool {
	return os.Getenv("APP_ENV") == "development"
}
