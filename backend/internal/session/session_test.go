package session

import (
	"bytes"
	"context"
	"errors"
	"log"
	"os"
	"strings"
	"testing"

	"google.golang.org/grpc"
	"google.golang.org/grpc/metadata"

	"github.com/Trol/Codevault/backend/internal/clientauth"
)

type seen struct {
	user, ip       string
	hasUser, hasIP bool
	handlerRan     bool
}

func lookup(_ context.Context, raw string) (string, bool, error) {
	switch raw {
	case "good":
		return "alice", true, nil
	case "broken":
		return "", false, errors.New("db down")
	}
	return "", false, nil
}

func run(t *testing.T, ctx context.Context, md metadata.MD) seen {
	t.Helper()
	return runWith(t, ctx, md, lookup, false)
}

func runWith(t *testing.T, ctx context.Context, md metadata.MD, lk Lookup, requireClient bool) seen {
	t.Helper()
	ctx = metadata.NewIncomingContext(ctx, md)
	var s seen
	_, err := Unary(lk, requireClient)(ctx, nil, &grpc.UnaryServerInfo{FullMethod: "/x.Y/Z"},
		func(ctx context.Context, _ any) (any, error) {
			s.handlerRan = true
			s.user, s.hasUser = UserFrom(ctx)
			s.ip, s.hasIP = ClientIPFrom(ctx)
			return nil, nil
		})
	if err != nil {
		t.Fatalf("err = %v", err)
	}
	return s
}

func frontend() context.Context {
	return clientauth.WithClient(context.Background(), clientauth.Client{Name: "web", Role: clientauth.RoleFrontend})
}

func TestValidTokenSetsUser(t *testing.T) {
	s := run(t, frontend(), metadata.Pairs(HeaderToken, "good"))
	if !s.hasUser || s.user != "alice" {
		t.Fatalf("seen = %+v", s)
	}
}

func TestAuthOffHonoursHeaders(t *testing.T) {
	s := run(t, context.Background(), metadata.Pairs(HeaderToken, "good"))
	if !s.hasUser || s.user != "alice" {
		t.Fatalf("seen = %+v", s)
	}
}

func TestUnknownOrExpiredTokenIsAnonymous(t *testing.T) {
	for _, md := range []metadata.MD{metadata.Pairs(HeaderToken, "expired"), metadata.Pairs(), metadata.Pairs(HeaderToken, "")} {
		s := run(t, frontend(), md)
		if !s.handlerRan || s.hasUser {
			t.Errorf("md %v: seen = %+v", md, s)
		}
	}
}

func TestNonFrontendHeadersIgnored(t *testing.T) {
	ctx := clientauth.WithClient(context.Background(), clientauth.Client{Name: "x", Role: "other"})
	s := run(t, ctx, metadata.Pairs(HeaderToken, "good", HeaderClientIP, "1.2.3.4"))
	if !s.handlerRan || s.hasUser || s.hasIP {
		t.Fatalf("seen = %+v", s)
	}
}

func TestClientIPCarried(t *testing.T) {
	s := run(t, frontend(), metadata.Pairs(HeaderClientIP, "1.2.3.4"))
	if !s.hasIP || s.ip != "1.2.3.4" || s.hasUser {
		t.Fatalf("seen = %+v", s)
	}
}

func TestRequireClientSkipsUnauthenticated(t *testing.T) {
	calls := 0
	lk := func(context.Context, string) (string, bool, error) { calls++; return "alice", true, nil }
	md := metadata.Pairs(HeaderToken, "good", HeaderClientIP, "1.2.3.4")
	s := runWith(t, context.Background(), md, lk, true)
	if !s.handlerRan || s.hasUser || s.hasIP || calls != 0 {
		t.Fatalf("seen = %+v, lookups = %d", s, calls)
	}
	s = runWith(t, frontend(), md, lk, true)
	if !s.hasUser || !s.hasIP || calls != 1 {
		t.Fatalf("authenticated: seen = %+v, lookups = %d", s, calls)
	}
}

func TestLookupErrorLoggedWithoutToken(t *testing.T) {
	var buf bytes.Buffer
	log.SetOutput(&buf)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	lk := func(context.Context, string) (string, bool, error) { return "", false, errors.New("db down") }
	s := runWith(t, frontend(), metadata.Pairs(HeaderToken, "secret-token"), lk, false)
	if !s.handlerRan || s.hasUser {
		t.Fatalf("seen = %+v", s)
	}
	out := buf.String()
	if !strings.Contains(out, "db down") || strings.Contains(out, "secret-token") {
		t.Fatalf("log = %q", out)
	}
	buf.Reset()
	run(t, frontend(), metadata.Pairs(HeaderToken, "expired"))
	if buf.Len() != 0 {
		t.Fatalf("not-found logged: %q", buf.String())
	}
}

func TestClientIPValidatedAndCanonical(t *testing.T) {
	for _, bad := range []string{"not-an-ip", "1.2.3", "1.2.3.4, 5.6.7.8", " 1.2.3.4", "1.2.3.4\n", "999.1.1.1", ""} {
		if s := run(t, frontend(), metadata.Pairs(HeaderClientIP, bad)); s.hasIP {
			t.Errorf("%q accepted as %q", bad, s.ip)
		}
	}
	for in, want := range map[string]string{"2001:0DB8:0:0:0:0:0:1": "2001:db8::1", "::ffff:1.2.3.4": "1.2.3.4", "1.2.3.4": "1.2.3.4"} {
		if s := run(t, frontend(), metadata.Pairs(HeaderClientIP, in)); !s.hasIP || s.ip != want {
			t.Errorf("%q -> %+v, want %q", in, s, want)
		}
	}
}
