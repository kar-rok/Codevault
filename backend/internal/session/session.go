// Package session resolves the buyer behind a request from a session token
// forwarded by the trusted frontend.
package session

import (
	"context"
	"log"
	"net"

	"google.golang.org/grpc"
	"google.golang.org/grpc/metadata"

	"github.com/Trol/Codevault/backend/internal/clientauth"
)

const (
	// HeaderToken names the metadata entry carrying the raw session token.
	HeaderToken = "x-session-token"
	// HeaderClientIP names the metadata entry carrying the end user's IP.
	HeaderClientIP = "x-client-ip"
)

// Lookup resolves a raw session token to a user id; ok is false when the
// token is unknown or expired. A non-nil err is a real failure (not "no
// rows") and must not echo the token.
type Lookup func(ctx context.Context, rawToken string) (userID string, ok bool, err error)

type userKey struct{}
type ipKey struct{}

// UserFrom returns the signed-in user id stored in ctx.
func UserFrom(ctx context.Context) (string, bool) {
	u, ok := ctx.Value(userKey{}).(string)
	return u, ok
}

// ClientIPFrom returns the end user's IP stored in ctx.
func ClientIPFrom(ctx context.Context) (string, bool) {
	ip, ok := ctx.Value(ipKey{}).(string)
	return ip, ok
}

// resolve reads the headers only from a frontend caller. With requireClient
// (client auth on) a call without an authenticated client is skipped entirely,
// so unauthenticated callers cause no lookups. With client auth off no client
// is attached and headers are honoured. Bad tokens mean anonymous, never
// errors; lookup failures are logged without the token.
func resolve(ctx context.Context, lookup Lookup, requireClient bool) context.Context {
	c, ok := clientauth.ClientFrom(ctx)
	if requireClient && !ok {
		return ctx
	}
	if ok && c.Role != clientauth.RoleFrontend {
		return ctx
	}
	md, _ := metadata.FromIncomingContext(ctx)
	if v := md.Get(HeaderClientIP); len(v) == 1 {
		if ip := net.ParseIP(v[0]); ip != nil {
			ctx = context.WithValue(ctx, ipKey{}, ip.String())
		}
	}
	if v := md.Get(HeaderToken); len(v) == 1 && v[0] != "" {
		id, found, err := lookup(ctx, v[0])
		if err != nil {
			log.Printf("session: lookup failed: %v", err)
		} else if found {
			ctx = context.WithValue(ctx, userKey{}, id)
		}
	}
	return ctx
}

// Unary returns the unary interceptor.
func Unary(lookup Lookup, requireClient bool) grpc.UnaryServerInterceptor {
	return func(ctx context.Context, req any, _ *grpc.UnaryServerInfo, h grpc.UnaryHandler) (any, error) {
		return h(resolve(ctx, lookup, requireClient), req)
	}
}

type wrappedStream struct {
	grpc.ServerStream
	ctx context.Context
}

func (w *wrappedStream) Context() context.Context { return w.ctx }

// Stream returns the streaming interceptor.
func Stream(lookup Lookup, requireClient bool) grpc.StreamServerInterceptor {
	return func(srv any, ss grpc.ServerStream, _ *grpc.StreamServerInfo, h grpc.StreamHandler) error {
		return h(srv, &wrappedStream{ServerStream: ss, ctx: resolve(ss.Context(), lookup, requireClient)})
	}
}
