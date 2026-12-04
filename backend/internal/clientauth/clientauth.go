// Package clientauth authenticates gRPC callers by a shared client key.
package clientauth

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
)

const (
	// HeaderID names the metadata entry carrying the client name.
	HeaderID = "x-client-id"
	// HeaderKey names the metadata entry carrying the raw client key.
	HeaderKey = "x-client-key"
	// RoleFrontend may call every RPC.
	RoleFrontend = "frontend"

	healthPrefix = "/grpc.health.v1.Health/"
)

// Client identifies an authenticated caller.
type Client struct {
	Name string
	Role string
}

type ctxKey struct{}

// ClientFrom returns the authenticated client stored in ctx.
func ClientFrom(ctx context.Context) (Client, bool) {
	c, ok := ctx.Value(ctxKey{}).(Client)
	return c, ok
}

type entry struct {
	hash [sha256.Size]byte
	role string
}

// Authenticator validates client keys; a name may hold several keys (rotation).
type Authenticator struct {
	byName map[string][]entry
}

var errUnauthenticated = status.Error(codes.Unauthenticated, "unauthenticated")

// Parse reads name:role:sha256hex entries separated by commas. Empty spec yields nil, nil.
func Parse(spec string) (*Authenticator, error) {
	if strings.TrimSpace(spec) == "" {
		return nil, nil
	}
	a := &Authenticator{byName: map[string][]entry{}}
	for i, raw := range strings.Split(spec, ",") {
		parts := strings.Split(raw, ":")
		for j := range parts {
			parts[j] = strings.TrimSpace(parts[j])
		}
		if len(parts) != 3 || parts[0] == "" {
			return nil, fmt.Errorf("clientauth: entry %d: want name:role:sha256hex", i+1)
		}
		if parts[1] != RoleFrontend {
			return nil, fmt.Errorf("clientauth: entry %d: unknown role %q", i+1, parts[1])
		}
		if len(parts[2]) != 2*sha256.Size {
			return nil, fmt.Errorf("clientauth: entry %d: hash must be %d hex chars", i+1, 2*sha256.Size)
		}
		b, err := hex.DecodeString(parts[2])
		if err != nil {
			return nil, fmt.Errorf("clientauth: entry %d: hash is not hex", i+1)
		}
		e := entry{role: parts[1]}
		copy(e.hash[:], b)
		a.byName[parts[0]] = append(a.byName[parts[0]], e)
	}
	return a, nil
}

// Clients returns the number of distinct client names.
func (a *Authenticator) Clients() int { return len(a.byName) }

// noEntries makes an unknown client cost one compare, like a known one.
var noEntries = []entry{{}}

// FromEnv builds an Authenticator from CLIENT_KEYS; production requires keys.
func FromEnv(appEnv, spec string) (*Authenticator, error) {
	a, err := Parse(spec)
	if err != nil {
		return nil, err
	}
	if a == nil && appEnv == "production" {
		return nil, errors.New("CLIENT_KEYS must be set in production")
	}
	return a, nil
}

func (a *Authenticator) authenticate(ctx context.Context, method string) (context.Context, error) {
	if strings.HasPrefix(method, healthPrefix) {
		return ctx, nil
	}
	md, _ := metadata.FromIncomingContext(ctx)
	ids, keys := md.Get(HeaderID), md.Get(HeaderKey)
	if len(ids) != 1 || len(keys) != 1 {
		return ctx, errUnauthenticated
	}
	sum := sha256.Sum256([]byte(keys[0]))
	entries, known := a.byName[ids[0]]
	if !known {
		entries = noEntries
	}
	role := ""
	for _, e := range entries {
		if subtle.ConstantTimeCompare(sum[:], e.hash[:]) == 1 {
			role = e.role
		}
	}
	if !known || role == "" {
		return ctx, errUnauthenticated
	}
	return context.WithValue(ctx, ctxKey{}, Client{Name: ids[0], Role: role}), nil
}

// Unary returns the unary interceptor.
func (a *Authenticator) Unary() grpc.UnaryServerInterceptor {
	return func(ctx context.Context, req any, info *grpc.UnaryServerInfo, h grpc.UnaryHandler) (any, error) {
		ctx, err := a.authenticate(ctx, info.FullMethod)
		if err != nil {
			return nil, err
		}
		return h(ctx, req)
	}
}

type wrappedStream struct {
	grpc.ServerStream
	ctx context.Context
}

func (w *wrappedStream) Context() context.Context { return w.ctx }

// Stream returns the streaming interceptor.
func (a *Authenticator) Stream() grpc.StreamServerInterceptor {
	return func(srv any, ss grpc.ServerStream, info *grpc.StreamServerInfo, h grpc.StreamHandler) error {
		ctx, err := a.authenticate(ss.Context(), info.FullMethod)
		if err != nil {
			return err
		}
		return h(srv, &wrappedStream{ServerStream: ss, ctx: ctx})
	}
}

// WithClient returns ctx carrying c as the authenticated client.
func WithClient(ctx context.Context, c Client) context.Context {
	return context.WithValue(ctx, ctxKey{}, c)
}
