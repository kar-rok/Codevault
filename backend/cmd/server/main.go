package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"github.com/Trol/Codevault/backend/internal/catalog"
	"github.com/Trol/Codevault/backend/internal/db"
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
	pool, err := pgxpool.New(context.Background(), dsn)
	if err != nil {
		return fmt.Errorf("connect database: %w", err)
	}
	defer pool.Close()

	store, closeStore, err := catalogStore(db.New(pool))
	if err != nil {
		return err
	}
	defer closeStore()

	srv, err := server.New(random.Uniform, server.Options{
		Reflection: isDevelopment(),
		Catalog:    catalog.NewService(store, time.Now),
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

// catalogStore puts Redis in front of Postgres when REDIS_URL is set.
func catalogStore(q *db.Queries) (catalog.Store, func(), error) {
	pg := catalog.NewPGStore(q)
	url := os.Getenv("REDIS_URL")
	if url == "" {
		log.Print("catalog cache: disabled (REDIS_URL unset)")
		return pg, func() {}, nil
	}
	opts, err := redis.ParseURL(url)
	if err != nil {
		return nil, nil, fmt.Errorf("parse REDIS_URL: %w", err)
	}
	rdb := redis.NewClient(catalog.RedisOptions(opts, catalog.DefaultCacheTTL))
	log.Printf("catalog cache: redis at %s", opts.Addr)
	return catalog.NewCachedStore(pg, rdb, catalog.DefaultCacheTTL), func() { _ = rdb.Close() }, nil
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
