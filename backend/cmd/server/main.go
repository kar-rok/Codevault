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

	srv, err := server.New(random.Uniform, server.Options{
		Reflection: isDevelopment(),
		Catalog:    catalog.NewService(db.New(pool), time.Now),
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

func listenAddr() string {
	if addr := os.Getenv("GRPC_ADDR"); addr != "" {
		return addr
	}
	return defaultAddr
}

func isDevelopment() bool {
	return os.Getenv("APP_ENV") == "development"
}
