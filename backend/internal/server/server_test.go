package server

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net"
	"testing"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials/insecure"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
	"google.golang.org/grpc/test/bufconn"

	randomv1 "github.com/Trol/Codevault/backend/gen/codevault/random/v1"
	"github.com/Trol/Codevault/backend/internal/clientauth"
	"github.com/Trol/Codevault/backend/internal/random"
)

func newClient(t *testing.T, gen random.Generator) randomv1.RandomNumberServiceClient {
	t.Helper()
	return randomv1.NewRandomNumberServiceClient(dial(t, gen, Options{}))
}

func dial(t *testing.T, gen random.Generator, opts Options) *grpc.ClientConn {
	t.Helper()
	srv, err := New(gen, opts)
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	lis := bufconn.Listen(1 << 20)
	go func() { _ = srv.Serve(lis) }()
	t.Cleanup(srv.Stop)

	conn, err := grpc.NewClient("passthrough:///bufnet",
		grpc.WithContextDialer(func(ctx context.Context, _ string) (net.Conn, error) { return lis.DialContext(ctx) }),
		grpc.WithTransportCredentials(insecure.NewCredentials()),
	)
	if err != nil {
		t.Fatalf("NewClient: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	return conn
}

func fixed(v int32) random.Generator {
	return func(_, _ int32) int32 { return v }
}

func TestGetRandomNumberSuccess(t *testing.T) {
	resp, err := newClient(t, fixed(5)).GetRandomNumber(context.Background(), &randomv1.GetRandomNumberRequest{Min: 1, Max: 100})
	if err != nil {
		t.Fatalf("GetRandomNumber: %v", err)
	}
	if resp.GetValue() != 5 {
		t.Errorf("value = %d, want 5", resp.GetValue())
	}
}

func TestGetRandomNumberMinEqualsMax(t *testing.T) {
	resp, err := newClient(t, random.Uniform).GetRandomNumber(context.Background(), &randomv1.GetRandomNumberRequest{Min: 9, Max: 9})
	if err != nil {
		t.Fatalf("GetRandomNumber: %v", err)
	}
	if resp.GetValue() != 9 {
		t.Errorf("value = %d, want 9", resp.GetValue())
	}
}

func TestGetRandomNumberMinGreaterThanMax(t *testing.T) {
	called := false
	client := newClient(t, func(_, _ int32) int32 { called = true; return 0 })
	_, err := client.GetRandomNumber(context.Background(), &randomv1.GetRandomNumberRequest{Min: 10, Max: 1})
	if status.Code(err) != codes.InvalidArgument {
		t.Errorf("code = %v, want InvalidArgument", status.Code(err))
	}
	if called {
		t.Error("generator called for invalid request")
	}
}

func TestGetRandomNumberOutOfRange(t *testing.T) {
	_, err := newClient(t, fixed(1)).GetRandomNumber(context.Background(), &randomv1.GetRandomNumberRequest{Min: 1, Max: 1_000_001})
	if status.Code(err) != codes.InvalidArgument {
		t.Errorf("code = %v, want InvalidArgument", status.Code(err))
	}
}

const reflectionService = "grpc.reflection.v1.ServerReflection"

func TestReflectionDisabledByDefault(t *testing.T) {
	srv, err := New(fixed(1), Options{})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	if _, ok := srv.GetServiceInfo()[reflectionService]; ok {
		t.Error("reflection registered without Options.Reflection")
	}
}

func TestReflectionEnabled(t *testing.T) {
	srv, err := New(fixed(1), Options{Reflection: true})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	if _, ok := srv.GetServiceInfo()[reflectionService]; !ok {
		t.Error("reflection not registered with Options.Reflection")
	}
}

func authConn(t *testing.T) *grpc.ClientConn {
	t.Helper()
	h := func(k string) string { s := sha256.Sum256([]byte(k)); return hex.EncodeToString(s[:]) }
	a, err := clientauth.Parse("web:frontend:" + h("secret") + ",other:frontend:" + h("other-secret"))
	if err != nil {
		t.Fatal(err)
	}
	return dial(t, fixed(5), Options{Auth: a})
}

func withKey(id, key string) context.Context {
	return metadata.AppendToOutgoingContext(context.Background(), "x-client-id", id, "x-client-key", key)
}

func requireUnauth(t *testing.T, err error) {
	t.Helper()
	if status.Code(err) != codes.Unauthenticated || status.Convert(err).Message() != "unauthenticated" {
		t.Errorf("err = %v, want Unauthenticated/unauthenticated", err)
	}
}

func TestAuthRejectsMissingKey(t *testing.T) {
	c := randomv1.NewRandomNumberServiceClient(authConn(t))
	_, err := c.GetRandomNumber(context.Background(), &randomv1.GetRandomNumberRequest{Min: 1, Max: 2})
	requireUnauth(t, err)
}

func TestAuthRejectsWrongKey(t *testing.T) {
	c := randomv1.NewRandomNumberServiceClient(authConn(t))
	_, err := c.GetRandomNumber(withKey("web", "nope"), &randomv1.GetRandomNumberRequest{Min: 1, Max: 2})
	requireUnauth(t, err)
	_, err = c.GetRandomNumber(withKey("ghost", "secret"), &randomv1.GetRandomNumberRequest{Min: 1, Max: 2})
	requireUnauth(t, err)
}

func TestAuthRejectsKeyUnderOtherClient(t *testing.T) {
	c := randomv1.NewRandomNumberServiceClient(authConn(t))
	_, err := c.GetRandomNumber(withKey("web", "other-secret"), &randomv1.GetRandomNumberRequest{Min: 1, Max: 2})
	requireUnauth(t, err)
}

func TestAuthAllowsHealthWithoutKey(t *testing.T) {
	h := healthpb.NewHealthClient(authConn(t))
	if _, err := h.Check(context.Background(), &healthpb.HealthCheckRequest{}); err != nil {
		t.Fatalf("Check: %v", err)
	}
	w, err := h.Watch(context.Background(), &healthpb.HealthCheckRequest{})
	if err != nil {
		t.Fatalf("Watch: %v", err)
	}
	if _, err := w.Recv(); err != nil {
		t.Fatalf("Watch Recv: %v", err)
	}
}

func TestAuthRejectsStreamWithoutKey(t *testing.T) {
	conn := dial(t, fixed(1), Options{Reflection: true, Auth: mustAuth(t)})
	desc := &grpc.StreamDesc{StreamName: "ServerReflectionInfo", ServerStreams: true, ClientStreams: true}
	st, err := conn.NewStream(context.Background(), desc, "/grpc.reflection.v1.ServerReflection/ServerReflectionInfo")
	if err == nil {
		err = st.RecvMsg(&healthpb.HealthCheckResponse{})
	}
	requireUnauth(t, err)
}

func mustAuth(t *testing.T) *clientauth.Authenticator {
	t.Helper()
	s := sha256.Sum256([]byte("k"))
	a, err := clientauth.Parse("web:frontend:" + hex.EncodeToString(s[:]))
	if err != nil {
		t.Fatal(err)
	}
	return a
}

func TestAuthAllowsValidKey(t *testing.T) {
	c := randomv1.NewRandomNumberServiceClient(authConn(t))
	resp, err := c.GetRandomNumber(withKey("web", "secret"), &randomv1.GetRandomNumberRequest{Min: 1, Max: 9})
	if err != nil {
		t.Fatalf("GetRandomNumber: %v", err)
	}
	if resp.GetValue() != 5 {
		t.Errorf("value = %d", resp.GetValue())
	}
}

func TestNoAuthWhenNil(t *testing.T) {
	_, err := newClient(t, fixed(5)).GetRandomNumber(context.Background(), &randomv1.GetRandomNumberRequest{Min: 1, Max: 2})
	if err != nil {
		t.Fatalf("err = %v", err)
	}
}
