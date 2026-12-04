//go:build integration

package sqli_test

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/types/known/timestamppb"

	authv1 "github.com/Trol/Codevault/backend/gen/codevault/auth/v1"
	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/ratelimit"
	"github.com/Trol/Codevault/backend/internal/session"
	"github.com/Trol/Codevault/backend/internal/testdb"
	"github.com/Trol/Codevault/backend/internal/testredis"
)

// writeInput feeds a payload to a create RPC under a fresh valid id. Accepted
// payloads must be stored verbatim (after the documented transform); rejected
// ones must leave every table unchanged.
type writeInput struct {
	name string
	call func(ctx context.Context, c authv1.AuthStoreServiceClient, p, id string) error
	// stored reads back the column the payload went into.
	stored string
	// want is the value the column must hold when the call succeeds.
	want func(p string) string
}

func verbatim(p string) string { return p }

func hashed(p string) string {
	sum := sha256.Sum256([]byte(p))
	return hex.EncodeToString(sum[:])
}

func soon() *timestamppb.Timestamp { return timestamppb.New(time.Now().Add(time.Hour)) }

var writeInputs = []writeInput{
	{"CreateUser.name", func(ctx context.Context, c authv1.AuthStoreServiceClient, p, id string) error {
		_, err := c.CreateUser(ctx, &authv1.CreateUserRequest{Id: id, Name: p, Email: id + "@example.com"})
		return err
	}, "SELECT name FROM users WHERE id = $1", verbatim},
	{"CreateUser.email", func(ctx context.Context, c authv1.AuthStoreServiceClient, p, id string) error {
		_, err := c.CreateUser(ctx, &authv1.CreateUserRequest{Id: id, Name: "n", Email: p})
		return err
	}, "SELECT email FROM users WHERE id = $1", strings.ToLower},
	{"CreateUser.email.local", func(ctx context.Context, c authv1.AuthStoreServiceClient, p, id string) error {
		_, err := c.CreateUser(ctx, &authv1.CreateUserRequest{Id: id, Name: "n", Email: p + "@example.com"})
		return err
	}, "SELECT email FROM users WHERE id = $1", func(p string) string { return strings.ToLower(p + "@example.com") }},
	{"CreateSession.token", func(ctx context.Context, c authv1.AuthStoreServiceClient, p, id string) error {
		_, err := c.CreateSession(ctx, &authv1.CreateSessionRequest{Id: id, UserId: "alice", Token: p, ExpiresAt: soon()})
		return err
	}, "SELECT token FROM sessions WHERE id = $1", hashed},
	{"CreateSession.ip_address", func(ctx context.Context, c authv1.AuthStoreServiceClient, p, id string) error {
		_, err := c.CreateSession(ctx, &authv1.CreateSessionRequest{Id: id, UserId: "alice", Token: id, ExpiresAt: soon(), IpAddress: p})
		return err
	}, "SELECT ip_address FROM sessions WHERE id = $1", verbatim},
	{"CreateSession.user_agent", func(ctx context.Context, c authv1.AuthStoreServiceClient, p, id string) error {
		_, err := c.CreateSession(ctx, &authv1.CreateSessionRequest{Id: id, UserId: "alice", Token: id, ExpiresAt: soon(), UserAgent: p})
		return err
	}, "SELECT user_agent FROM sessions WHERE id = $1", verbatim},
	{"CreateVerification.identifier", func(ctx context.Context, c authv1.AuthStoreServiceClient, p, id string) error {
		_, err := c.CreateVerification(ctx, &authv1.CreateVerificationRequest{Id: id, Identifier: p, Value: "v", ExpiresAt: soon()})
		return err
	}, "SELECT identifier FROM verifications WHERE id = $1", verbatim},
	{"CreateAccount.account_id", func(ctx context.Context, c authv1.AuthStoreServiceClient, p, id string) error {
		_, err := c.CreateAccount(ctx, &authv1.CreateAccountRequest{Id: id, UserId: "alice", AccountId: p, ProviderId: "magic-link"})
		return err
	}, "SELECT account_id FROM accounts WHERE id = $1", verbatim},
	{"CreateAccount.provider_id", func(ctx context.Context, c authv1.AuthStoreServiceClient, p, id string) error {
		_, err := c.CreateAccount(ctx, &authv1.CreateAccountRequest{Id: id, UserId: "alice", AccountId: "a", ProviderId: p})
		return err
	}, "SELECT provider_id FROM accounts WHERE id = $1", verbatim},
	{"CreateAccount.scope", func(ctx context.Context, c authv1.AuthStoreServiceClient, p, id string) error {
		_, err := c.CreateAccount(ctx, &authv1.CreateAccountRequest{Id: id, UserId: "alice", AccountId: "a", ProviderId: "magic-link", Scope: p})
		return err
	}, "SELECT coalesce(scope, '') FROM accounts WHERE id = $1", verbatim},
}

// deleteInputs target rows that do not exist: OK or InvalidArgument, nothing removed.
var deleteInputs = []struct {
	name string
	call func(ctx context.Context, c authv1.AuthStoreServiceClient, p string) error
}{
	{"DeleteSession.id", func(ctx context.Context, c authv1.AuthStoreServiceClient, p string) error {
		_, err := c.DeleteSession(ctx, &authv1.DeleteSessionRequest{Key: &authv1.DeleteSessionRequest_Id{Id: p}})
		return err
	}},
	{"DeleteSession.token", func(ctx context.Context, c authv1.AuthStoreServiceClient, p string) error {
		_, err := c.DeleteSession(ctx, &authv1.DeleteSessionRequest{Key: &authv1.DeleteSessionRequest_Token{Token: p}})
		return err
	}},
	{"DeleteVerification.id", func(ctx context.Context, c authv1.AuthStoreServiceClient, p string) error {
		_, err := c.DeleteVerification(ctx, &authv1.DeleteVerificationRequest{Key: &authv1.DeleteVerificationRequest_Id{Id: p}})
		return err
	}},
	{"DeleteVerification.identifier", func(ctx context.Context, c authv1.AuthStoreServiceClient, p string) error {
		_, err := c.DeleteVerification(ctx, &authv1.DeleteVerificationRequest{Key: &authv1.DeleteVerificationRequest_Identifier{Identifier: p}})
		return err
	}},
	{"DeleteUserSessions.user_id", func(ctx context.Context, c authv1.AuthStoreServiceClient, p string) error {
		_, err := c.DeleteUserSessions(ctx, &authv1.DeleteUserSessionsRequest{UserId: p})
		return err
	}},
}

type counts struct {
	catalog db.CountAllTablesRow
	auth    [5]int64
}

func countAll(ctx context.Context, t *testing.T, pool *pgxpool.Pool) counts {
	t.Helper()
	var c counts
	var err error
	if c.catalog, err = db.New(pool).CountAllTables(ctx); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM users), (SELECT count(*) FROM sessions),
		(SELECT count(*) FROM verifications), (SELECT count(*) FROM accounts), (SELECT count(*) FROM orders)`).
		Scan(&c.auth[0], &c.auth[1], &c.auth[2], &c.auth[3], &c.auth[4]); err != nil {
		t.Fatal(err)
	}
	return c
}

func TestSQLInjectionAuthWrites(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	c := testdb.AuthStoreClient(t, pool)
	// A session and verification that must survive every delete payload.
	if _, err := c.CreateSession(ctx, &authv1.CreateSessionRequest{Id: "keep", UserId: "bob", Token: "keep", ExpiresAt: soon()}); err != nil {
		t.Fatal(err)
	}
	if _, err := c.CreateVerification(ctx, &authv1.CreateVerificationRequest{Id: "keep", Identifier: "keep", Value: "v", ExpiresAt: soon()}); err != nil {
		t.Fatal(err)
	}

	n := 0
	for _, in := range writeInputs {
		for _, p := range payloads {
			n++
			id := fmt.Sprintf("sqli-%d", n)
			before := countAll(ctx, t, pool)
			err := in.call(ctx, c, p, id)
			code := status.Code(err)
			if code == codes.OK {
				var got string
				if err := pool.QueryRow(ctx, in.stored, id).Scan(&got); err != nil {
					t.Errorf("%s %q: read back: %v", in.name, p, err)
				} else if want := in.want(p); got != want {
					t.Errorf("%s %q: stored %q, want %q", in.name, p, got, want)
				}
				continue
			}
			if code != codes.InvalidArgument && code != codes.AlreadyExists {
				t.Errorf("%s %q: code = %v, want OK, InvalidArgument or AlreadyExists", in.name, p, code)
			}
			if after := countAll(ctx, t, pool); after != before {
				t.Errorf("%s %q: rejected but row counts changed: %+v -> %+v", in.name, p, before, after)
			}
		}
	}

	// Rows stored above legitimately match delete payloads; drop them so only
	// the "keep" rows remain and any deletion means a payload matched too much.
	for _, table := range []string{"sessions", "verifications", "accounts", "users"} {
		if _, err := pool.Exec(ctx, "DELETE FROM "+table+" WHERE id LIKE 'sqli-%'"); err != nil {
			t.Fatal(err)
		}
	}
	before := countAll(ctx, t, pool)
	for _, in := range deleteInputs {
		for _, p := range payloads {
			if code := status.Code(in.call(ctx, c, p)); code != codes.OK && code != codes.InvalidArgument {
				t.Errorf("%s %q: code = %v, want OK or InvalidArgument", in.name, p, code)
			}
		}
	}
	if after := countAll(ctx, t, pool); after != before {
		t.Errorf("deletes changed row counts: %+v -> %+v", before, after)
	}
}

// TestSQLInjectionEmailRateLimit feeds every payload to CheckEmailRateLimit.
// The address only reaches Redis as a hash, so Postgres must stay untouched
// and every key must carry a hex digest or the month, never the payload.
func TestSQLInjectionEmailRateLimit(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	rdb := testredis.Start(t)
	c := testdb.AuthStoreClientWithLimiter(t, pool, ratelimit.New(rdb, 1000, time.Now))
	before := countAll(ctx, t, pool)
	for _, p := range payloads {
		for _, email := range []string{p, p + "@example.com"} {
			_, err := c.CheckEmailRateLimit(ctx, &authv1.CheckEmailRateLimitRequest{Email: email})
			if code := status.Code(err); code != codes.OK && code != codes.InvalidArgument {
				t.Errorf("%q: code = %v, want OK or InvalidArgument", email, code)
			}
		}
	}
	if after := countAll(ctx, t, pool); after != before {
		t.Errorf("row counts changed: %+v -> %+v", before, after)
	}
	keys, err := rdb.Keys(ctx, "*").Result()
	if err != nil {
		t.Fatal(err)
	}
	re := regexp.MustCompile(`^rl:email:([0-9a-f]{64}|month:[0-9]{4}-[0-9]{2})$`)
	for _, k := range keys {
		if !re.MatchString(k) {
			t.Errorf("unexpected redis key %q", k)
		}
	}
}

// TestSQLInjectionClientIPHeader sends every payload as x-client-ip. Invalid
// values are dropped, so no rl:ip: key may contain a payload.
func TestSQLInjectionClientIPHeader(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	rdb := testredis.Start(t)
	c := testdb.AuthStoreClientWithLimiter(t, pool, ratelimit.New(rdb, 1000, time.Now))
	before := countAll(ctx, t, pool)
	for _, p := range payloads {
		cctx := metadata.AppendToOutgoingContext(ctx, session.HeaderClientIP, p)
		// gRPC refuses to send some payloads as header values; those never reach the server.
		_, _ = c.CheckEmailRateLimit(cctx, &authv1.CheckEmailRateLimitRequest{Email: "a@example.com"})
	}
	if after := countAll(ctx, t, pool); after != before {
		t.Errorf("row counts changed: %+v -> %+v", before, after)
	}
	keys, err := rdb.Keys(ctx, "rl:ip:*").Result()
	if err != nil {
		t.Fatal(err)
	}
	re := regexp.MustCompile(`^rl:ip:([0-9.]+|[0-9a-f:]+/64)$`)
	for _, k := range keys {
		if !re.MatchString(k) {
			t.Errorf("unexpected ip key %q", k)
		}
	}
}
