// Package server builds the backend gRPC server.
package server

import (
	"fmt"

	"buf.build/go/protovalidate"
	protovalidatemw "github.com/grpc-ecosystem/go-grpc-middleware/v2/interceptors/protovalidate"
	"google.golang.org/grpc"
	"google.golang.org/grpc/health"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
	"google.golang.org/grpc/reflection"

	catalogv1 "github.com/Trol/Codevault/backend/gen/codevault/catalog/v1"
	ordersv1 "github.com/Trol/Codevault/backend/gen/codevault/orders/v1"
	randomv1 "github.com/Trol/Codevault/backend/gen/codevault/random/v1"
	"github.com/Trol/Codevault/backend/internal/clientauth"
	"github.com/Trol/Codevault/backend/internal/random"
)

// Options configures optional server features.
type Options struct {
	// Reflection exposes the schema for tools like grpcurl. Development only.
	Reflection bool
	// Catalog is registered when set; nil leaves the service out (tests).
	Catalog catalogv1.CatalogServiceServer
	// Orders is registered when set; nil leaves the service out (tests).
	Orders ordersv1.OrdersServiceServer
	// Auth enforces client keys when set; nil disables authentication.
	Auth *clientauth.Authenticator
}

// New returns a gRPC server with validation and health registered.
func New(gen random.Generator, opts Options) (*grpc.Server, error) {
	validator, err := protovalidate.New()
	if err != nil {
		return nil, fmt.Errorf("server: create validator: %w", err)
	}
	unary := []grpc.UnaryServerInterceptor{protovalidatemw.UnaryServerInterceptor(validator)}
	var stream []grpc.StreamServerInterceptor
	if opts.Auth != nil {
		unary = append([]grpc.UnaryServerInterceptor{opts.Auth.Unary()}, unary...)
		stream = append(stream, opts.Auth.Stream())
	}
	srv := grpc.NewServer(grpc.ChainUnaryInterceptor(unary...), grpc.ChainStreamInterceptor(stream...))
	randomv1.RegisterRandomNumberServiceServer(srv, random.NewService(gen))
	if opts.Catalog != nil {
		catalogv1.RegisterCatalogServiceServer(srv, opts.Catalog)
	}
	if opts.Orders != nil {
		ordersv1.RegisterOrdersServiceServer(srv, opts.Orders)
	}
	healthpb.RegisterHealthServer(srv, health.NewServer())
	if opts.Reflection {
		reflection.Register(srv)
	}
	return srv, nil
}
