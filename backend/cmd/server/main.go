package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"github.com/Trol/Codevault/backend/internal/account"
	"github.com/Trol/Codevault/backend/internal/authstore"
	"github.com/Trol/Codevault/backend/internal/bootstrap"
	"github.com/Trol/Codevault/backend/internal/cart"
	"github.com/Trol/Codevault/backend/internal/catalog"
	"github.com/Trol/Codevault/backend/internal/clientauth"
	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/igdb"
	"github.com/Trol/Codevault/backend/internal/orders"
	"github.com/Trol/Codevault/backend/internal/random"
	"github.com/Trol/Codevault/backend/internal/ratelimit"
	"github.com/Trol/Codevault/backend/internal/server"
	"github.com/Trol/Codevault/backend/internal/support"
	"github.com/Trol/Codevault/backend/internal/wallet"
)

const (
	defaultAddr            = ":50051"
	defaultEmailMonthlyCap = 10
)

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
		MockReseed:  mockReseedFromEnv(os.Getenv),
	})
	if err != nil {
		return fmt.Errorf("bootstrap: %w", err)
	}

	pool, err := openPool(context.Background(), dsn)
	if err != nil {
		return fmt.Errorf("connect database: %w", err)
	}
	defer pool.Close()

	rdb, err := openRedis()
	if err != nil {
		return err
	}
	if rdb != nil {
		defer func() { _ = rdb.Close() }()
	}
	if err := requireRedis(os.Getenv("APP_ENV"), rdb); err != nil {
		return err
	}
	store, inv := catalogStore(db.New(pool), rdb)
	catalogSvc := catalog.NewService(store, time.Now)
	// Checkout prices skip the cache: an order is always priced from Postgres.
	pricing := catalog.NewService(catalog.NewPGStore(db.New(pool), time.Now), time.Now)
	ordersSvc := orders.NewService(orders.NewStore(pool, time.Now, inv), pricing.UnitPrices)

	authStore := authstore.NewStore(db.New(pool))
	monthlyCap, err := emailMonthlyCap(os.Getenv("EMAIL_MONTHLY_CAP"))
	if err != nil {
		return err
	}
	var limiter authstore.EmailLimiter
	if rdb != nil {
		limiter = ratelimit.New(rdb, monthlyCap, time.Now)
	} else {
		log.Print("email rate limit: REDIS_URL unset, magic-link requests will be denied")
	}
	srv, err := server.New(random.Uniform, server.Options{
		Reflection: isDevelopment(),
		Catalog:    catalogSvc,
		Orders:     ordersSvc,
		AuthStore:  authstore.NewService(authStore, limiter).WithDemoUsers(account.NewDemoUsers(pool, time.Now)),
		Wallet: wallet.NewService(pool,
			ratelimit.NewWindow(rdb, wallet.RedeemLimitPrefix, wallet.RedeemLimit, wallet.RedeemWindow)),
		Support: support.NewService(pool,
			ratelimit.NewWindow(rdb, support.WriteLimitPrefix, support.WriteLimit, support.WriteWindow), time.Now),
		Cart:    cart.NewService(cart.NewStore(pool)),
		Session: authStore.LookupSession,
		Auth:    auth,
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
	go authStore.Sweep(ctx, authstore.SweepInterval)
	account.StartCleanup(ctx, pool, account.CleanupInterval)
	startIGDBBackfill(ctx, pool)
	go func() {
		<-ctx.Done()
		srv.GracefulStop()
	}()

	log.Printf("grpc server listening on %s", lis.Addr())
	return srv.Serve(lis)
}

// startIGDBBackfill fills unchecked games from IGDB in the background when
// the Twitch and R2 keys are set; serving never waits for it.
func startIGDBBackfill(ctx context.Context, pool *pgxpool.Pool) {
	cfg, ok, reason := igdb.ConfigFromEnv(os.Getenv)
	if !ok {
		log.Printf("igdb backfill: off (%s)", reason)
		return
	}
	httpClient := &http.Client{Timeout: 30 * time.Second}
	client := igdb.NewClient(httpClient, cfg.TwitchClientID, cfg.TwitchClientSecret)
	uploader := igdb.NewR2Uploader(cfg.R2)
	go func() {
		// Backfill logs its own outcome; a stopped run is retried on the next start.
		_, _ = igdb.Backfill(ctx, pool, client, httpClient, uploader)
	}()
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

// openRedis connects to REDIS_URL, or returns nil when it is unset.
func openRedis() (*redis.Client, error) {
	url := os.Getenv("REDIS_URL")
	if url == "" {
		return nil, nil
	}
	opts, err := redis.ParseURL(url)
	if err != nil {
		return nil, fmt.Errorf("parse REDIS_URL: %w", err)
	}
	log.Printf("redis at %s", opts.Addr)
	return redis.NewClient(catalog.RedisOptions(opts, catalog.DefaultCacheTTL)), nil
}

// catalogStore puts Redis in front of Postgres when rdb is set. The returned
// invalidator drops cached products whose stock changed.
func catalogStore(q *db.Queries, rdb *redis.Client) (catalog.Store, orders.Invalidator) {
	pg := catalog.NewPGStore(q, time.Now)
	if rdb == nil {
		log.Print("catalog cache: disabled (REDIS_URL unset)")
		return pg, noInvalidation{}
	}
	cached := catalog.NewCachedStore(pg, rdb, catalog.DefaultCacheTTL)
	return cached, cached
}

func listenAddr() string {
	if addr := os.Getenv("GRPC_ADDR"); addr != "" {
		return addr
	}
	return defaultAddr
}

// requireRedis fails startup in production without Redis: the email rate limit
// lives there, and without it every magic-link request would be denied.
func requireRedis(appEnv string, rdb *redis.Client) error {
	if appEnv == "production" && rdb == nil {
		return errors.New("REDIS_URL must be set in production")
	}
	return nil
}

// emailMonthlyCap parses EMAIL_MONTHLY_CAP: real emails sent per calendar
// month, site-wide. Unset means defaultEmailMonthlyCap.
func emailMonthlyCap(raw string) (int64, error) {
	if raw == "" {
		return defaultEmailMonthlyCap, nil
	}
	n, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || n < 0 {
		return 0, fmt.Errorf("EMAIL_MONTHLY_CAP must be a whole number >= 0, got %q", raw)
	}
	return n, nil
}

// mockReseedFromEnv reads MOCK_RESEED_ON_SEED_CHANGE. Unset, it is on only
// with APP_ENV=production, so a developer's local database is never wiped by
// a backend start. An unparsable value turns it off.
//
// MOCK DATA ONLY: the re-seed drops the whole database. Never enable it for a
// real production database.
func mockReseedFromEnv(getenv func(string) string) bool {
	raw := getenv("MOCK_RESEED_ON_SEED_CHANGE")
	if raw == "" {
		return getenv("APP_ENV") == "production"
	}
	on, err := strconv.ParseBool(raw)
	if err != nil {
		log.Printf("MOCK_RESEED_ON_SEED_CHANGE=%q is not a boolean; mock re-seed off", raw)
		return false
	}
	return on
}

func isDevelopment() bool {
	return os.Getenv("APP_ENV") == "development"
}
