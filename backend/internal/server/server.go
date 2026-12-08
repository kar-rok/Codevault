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

	authv1 "github.com/Trol/Codevault/backend/gen/codevault/auth/v1"
	cartv1 "github.com/Trol/Codevault/backend/gen/codevault/cart/v1"
	catalogv1 "github.com/Trol/Codevault/backend/gen/codevault/catalog/v1"
	ordersv1 "github.com/Trol/Codevault/backend/gen/codevault/orders/v1"
	randomv1 "github.com/Trol/Codevault/backend/gen/codevault/random/v1"
	supportv1 "github.com/Trol/Codevault/backend/gen/codevault/support/v1"
	walletv1 "github.com/Trol/Codevault/backend/gen/codevault/wallet/v1"
	"github.com/Trol/Codevault/backend/internal/clientauth"
	"github.com/Trol/Codevault/backend/internal/random"
	"github.com/Trol/Codevault/backend/internal/session"
)

// Options configures optional server features.
type Options struct {
	// Reflection exposes the schema for tools like grpcurl. Development only.
	Reflection bool
	// Catalog is registered when set; nil leaves the service out (tests).
	Catalog catalogv1.CatalogServiceServer
	// Orders is registered when set; nil leaves the service out (tests).
	Orders ordersv1.OrdersServiceServer
	// AuthStore is registered when set; nil leaves the service out (tests).
	AuthStore authv1.AuthStoreServiceServer
	// Wallet is registered when set; nil leaves the service out (tests).
	Wallet walletv1.WalletServiceServer
	// Support is registered when set; nil leaves the service out (tests).
	Support supportv1.SupportServiceServer
	// Cart is registered when set; nil leaves the service out (tests).
	Cart cartv1.CartServiceServer
	// Auth enforces client keys when set; nil disables authentication.
	Auth *clientauth.Authenticator
	// Session resolves session tokens to users; nil leaves every caller anonymous.
	Session session.Lookup
}

// New returns a gRPC server with validation and health registered.
func New(gen random.Generator, opts Options) (*grpc.Server, error) {
	validator, err := protovalidate.New()
	if err != nil {
		return nil, fmt.Errorf("server: create validator: %w", err)
	}
	var unary []grpc.UnaryServerInterceptor
	var stream []grpc.StreamServerInterceptor
	if opts.Auth != nil {
		unary = append(unary, opts.Auth.Unary())
		stream = append(stream, opts.Auth.Stream())
	}
	if opts.Session != nil {
		unary = append(unary, session.Unary(opts.Session, opts.Auth != nil))
		stream = append(stream, session.Stream(opts.Session, opts.Auth != nil))
	}
	unary = append(unary, protovalidatemw.UnaryServerInterceptor(validator))
	srv := grpc.NewServer(grpc.ChainUnaryInterceptor(unary...), grpc.ChainStreamInterceptor(stream...))
	randomv1.RegisterRandomNumberServiceServer(srv, random.NewService(gen))
	if opts.Catalog != nil {
		catalogv1.RegisterCatalogServiceServer(srv, opts.Catalog)
	}
	if opts.Orders != nil {
		ordersv1.RegisterOrdersServiceServer(srv, opts.Orders)
	}
	if opts.AuthStore != nil {
		authv1.RegisterAuthStoreServiceServer(srv, opts.AuthStore)
	}
	if opts.Wallet != nil {
		walletv1.RegisterWalletServiceServer(srv, opts.Wallet)
	}
	if opts.Support != nil {
		supportv1.RegisterSupportServiceServer(srv, opts.Support)
	}
	if opts.Cart != nil {
		cartv1.RegisterCartServiceServer(srv, opts.Cart)
	}
	healthpb.RegisterHealthServer(srv, health.NewServer())
	if opts.Reflection {
		reflection.Register(srv)
	}
	return srv, nil
}
