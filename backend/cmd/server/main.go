package main

import (
	"context"
	"log"
	"net"
	"os"
	"os/signal"
	"syscall"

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
	srv, err := server.New(random.Uniform, server.Options{Reflection: isDevelopment()})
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
