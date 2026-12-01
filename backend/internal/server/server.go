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

	randomv1 "github.com/Trol/Codevault/backend/gen/codevault/random/v1"
	"github.com/Trol/Codevault/backend/internal/random"
)

// Options configures optional server features.
type Options struct {
	// Reflection exposes the schema for tools like grpcurl. Development only.
	Reflection bool
}

// New returns a gRPC server with validation and health registered.
func New(gen random.Generator, opts Options) (*grpc.Server, error) {
	validator, err := protovalidate.New()
	if err != nil {
		return nil, fmt.Errorf("server: create validator: %w", err)
	}
	srv := grpc.NewServer(grpc.UnaryInterceptor(protovalidatemw.UnaryServerInterceptor(validator)))
	randomv1.RegisterRandomNumberServiceServer(srv, random.NewService(gen))
	healthpb.RegisterHealthServer(srv, health.NewServer())
	if opts.Reflection {
		reflection.Register(srv)
	}
	return srv, nil
}
