package server

import (
	"context"
	"net"
	"testing"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/status"
	"google.golang.org/grpc/test/bufconn"

	randomv1 "github.com/Trol/Codevault/backend/gen/codevault/random/v1"
	"github.com/Trol/Codevault/backend/internal/random"
)

func newClient(t *testing.T, gen random.Generator) randomv1.RandomNumberServiceClient {
	t.Helper()
	srv, err := New(gen, Options{})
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
	return randomv1.NewRandomNumberServiceClient(conn)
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
