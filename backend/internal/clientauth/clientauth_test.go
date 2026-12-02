package clientauth

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"testing"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
)

func hashOf(k string) string {
	s := sha256.Sum256([]byte(k))
	return hex.EncodeToString(s[:])
}

func TestParseRejectsMalformed(t *testing.T) {
	good := hashOf("k")
	for _, spec := range []string{
		"frontend",
		"frontend:frontend",
		"frontend:frontend:zz",
		"frontend:frontend:" + good[:63],
		"frontend:admin:" + good,
	} {
		if _, err := Parse(spec); err == nil {
			t.Errorf("Parse(%q) = nil error", spec)
		}
	}
}

func call(t *testing.T, a *Authenticator, id, key string) (Client, error) {
	t.Helper()
	md := metadata.Pairs(HeaderID, id, HeaderKey, key)
	ctx := metadata.NewIncomingContext(context.Background(), md)
	var got Client
	_, err := a.Unary()(ctx, nil, &grpc.UnaryServerInfo{FullMethod: "/x.Y/Z"},
		func(ctx context.Context, _ any) (any, error) {
			got, _ = ClientFrom(ctx)
			return nil, nil
		})
	return got, err
}

func TestParseAllowsRotation(t *testing.T) {
	a, err := Parse("web:frontend:" + hashOf("old") + ",web:frontend:" + strings.ToUpper(hashOf("new")))
	if err != nil {
		t.Fatal(err)
	}
	for _, k := range []string{"old", "new"} {
		c, err := call(t, a, "web", k)
		if err != nil || c.Name != "web" || c.Role != RoleFrontend {
			t.Errorf("key %q: client=%+v err=%v", k, c, err)
		}
	}
	if _, err := call(t, a, "web", "other"); status.Code(err) != codes.Unauthenticated {
		t.Errorf("wrong key err = %v", err)
	}
}

func TestParseEmpty(t *testing.T) {
	a, err := Parse("")
	if a != nil || err != nil {
		t.Errorf("Parse empty = %v, %v", a, err)
	}
}

func TestFromEnvProductionRequiresKeys(t *testing.T) {
	if _, err := FromEnv("production", ""); err == nil || err.Error() != "CLIENT_KEYS must be set in production" {
		t.Errorf("production err = %v", err)
	}
	if a, err := FromEnv("development", ""); a != nil || err != nil {
		t.Errorf("development = %v, %v", a, err)
	}
}

func TestParseTrimsFields(t *testing.T) {
	h := sha256.Sum256([]byte("k"))
	a, err := Parse(" web : frontend : " + hex.EncodeToString(h[:]) + " ")
	if err != nil {
		t.Fatalf("Parse: %v", err)
	}
	if _, ok := a.byName["web"]; !ok {
		t.Fatalf("name not trimmed: %v", a.byName)
	}
}

func TestClientsCountsNamesNotKeys(t *testing.T) {
	h1, h2 := sha256.Sum256([]byte("a")), sha256.Sum256([]byte("b"))
	a, err := Parse("web:frontend:" + hex.EncodeToString(h1[:]) + ",web:frontend:" + hex.EncodeToString(h2[:]))
	if err != nil {
		t.Fatalf("Parse: %v", err)
	}
	if got := a.Clients(); got != 1 {
		t.Fatalf("Clients() = %d, want 1", got)
	}
}
