//go:build integration

package authstore_test

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"sync"
	"testing"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/types/known/timestamppb"

	authv1 "github.com/Trol/Codevault/backend/gen/codevault/auth/v1"
	"github.com/Trol/Codevault/backend/internal/authstore"
	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/session"
	"github.com/Trol/Codevault/backend/internal/testdb"
)

func wantCode(t *testing.T, err error, want codes.Code) {
	t.Helper()
	if got := status.Code(err); got != want {
		t.Fatalf("code = %v (%v), want %v", got, err, want)
	}
}

func sha256hex(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

func later() *timestamppb.Timestamp { return timestamppb.New(time.Now().Add(time.Hour)) }

func TestSessionTokenStoredHashed(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	c := testdb.AuthStoreClient(t, pool)

	created, err := c.CreateSession(ctx, &authv1.CreateSessionRequest{
		Id: "s1", UserId: "alice", Token: "raw-token", ExpiresAt: later(), UserAgent: "ua", IpAddress: "127.0.0.1",
	})
	if err != nil {
		t.Fatal(err)
	}
	if created.Session.Token != sha256hex("raw-token") {
		t.Fatalf("created token = %q", created.Session.Token)
	}
	var stored string
	if err := pool.QueryRow(ctx, "SELECT token FROM sessions WHERE id = 's1'").Scan(&stored); err != nil {
		t.Fatal(err)
	}
	if stored != sha256hex("raw-token") {
		t.Fatalf("stored token = %q", stored)
	}
	got, err := c.GetSessionByToken(ctx, &authv1.GetSessionByTokenRequest{Token: "raw-token"})
	if err != nil {
		t.Fatal(err)
	}
	if got.Session.Id != "s1" || got.Session.UserId != "alice" || got.Session.Token == "raw-token" || got.Session.UserAgent != "ua" {
		t.Fatalf("session = %+v", got.Session)
	}
	// A stored hash used as a token must not match.
	_, err = c.GetSessionByToken(ctx, &authv1.GetSessionByTokenRequest{Token: stored})
	wantCode(t, err, codes.NotFound)
}

func TestGetSessionByUnknownTokenNotFound(t *testing.T) {
	c := testdb.AuthStoreClient(t, testdb.Pool(t, testdb.Start(t)))
	_, err := c.GetSessionByToken(context.Background(), &authv1.GetSessionByTokenRequest{Token: "nope"})
	wantCode(t, err, codes.NotFound)
}

func TestDeleteUserCascadesSessions(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	c := testdb.AuthStoreClient(t, pool)

	if _, err := c.CreateUser(ctx, &authv1.CreateUserRequest{Id: "u1", Name: "U", Email: "u1@example.com"}); err != nil {
		t.Fatal(err)
	}
	for _, s := range []struct{ id, token string }{{"s1", "t1"}, {"s2", "t2"}} {
		if _, err := c.CreateSession(ctx, &authv1.CreateSessionRequest{Id: s.id, UserId: "u1", Token: s.token, ExpiresAt: later()}); err != nil {
			t.Fatal(err)
		}
	}
	list, err := c.ListSessions(ctx, &authv1.ListSessionsRequest{UserId: "u1"})
	if err != nil || len(list.Sessions) != 2 {
		t.Fatalf("sessions = %+v, %v", list, err)
	}
	if _, err := pool.Exec(ctx, "DELETE FROM users WHERE id = 'u1'"); err != nil {
		t.Fatal(err)
	}
	_, err = c.GetSessionByToken(ctx, &authv1.GetSessionByTokenRequest{Token: "t1"})
	wantCode(t, err, codes.NotFound)
	list, err = c.ListSessions(ctx, &authv1.ListSessionsRequest{UserId: "u1"})
	if err != nil || len(list.Sessions) != 0 {
		t.Fatalf("sessions after delete = %+v, %v", list, err)
	}
}

func TestVerificationRoundTrip(t *testing.T) {
	ctx := context.Background()
	c := testdb.AuthStoreClient(t, testdb.Pool(t, testdb.Start(t)))

	if _, err := c.CreateVerification(ctx, &authv1.CreateVerificationRequest{
		Id: "v1", Identifier: "magic-link:abc", Value: "payload", ExpiresAt: later(),
	}); err != nil {
		t.Fatal(err)
	}
	got, err := c.GetVerification(ctx, &authv1.GetVerificationRequest{Identifier: "magic-link:abc"})
	if err != nil || got.Verification.Id != "v1" || got.Verification.Value != "payload" {
		t.Fatalf("verification = %+v, %v", got, err)
	}
	if _, err := c.DeleteVerification(ctx, &authv1.DeleteVerificationRequest{Key: &authv1.DeleteVerificationRequest_Identifier{Identifier: "magic-link:abc"}}); err != nil {
		t.Fatal(err)
	}
	_, err = c.GetVerification(ctx, &authv1.GetVerificationRequest{Identifier: "magic-link:abc"})
	wantCode(t, err, codes.NotFound)
}

func TestCreateUserDuplicateEmail(t *testing.T) {
	ctx := context.Background()
	c := testdb.AuthStoreClient(t, testdb.Pool(t, testdb.Start(t)))
	// Seeded alice@example.com; emails are case-insensitive.
	_, err := c.CreateUser(ctx, &authv1.CreateUserRequest{Id: "u2", Name: "A", Email: "Alice@Example.com"})
	wantCode(t, err, codes.AlreadyExists)
}

func TestUserAndAccountRoundTrip(t *testing.T) {
	ctx := context.Background()
	c := testdb.AuthStoreClient(t, testdb.Pool(t, testdb.Start(t)))

	if _, err := c.CreateUser(ctx, &authv1.CreateUserRequest{Id: "u3", Name: "Neo", Email: "Neo@Example.com"}); err != nil {
		t.Fatal(err)
	}
	got, err := c.GetUser(ctx, &authv1.GetUserRequest{Key: &authv1.GetUserRequest_Email{Email: "NEO@example.com"}})
	if err != nil || got.User.Id != "u3" || got.User.Email != "neo@example.com" {
		t.Fatalf("user = %+v, %v", got, err)
	}
	verified := true
	upd, err := c.UpdateUser(ctx, &authv1.UpdateUserRequest{Id: "u3", EmailVerified: &verified})
	if err != nil || !upd.User.EmailVerified || upd.User.Name != "Neo" {
		t.Fatalf("update = %+v, %v", upd, err)
	}
	_, err = c.UpdateUser(ctx, &authv1.UpdateUserRequest{Id: "missing", EmailVerified: &verified})
	wantCode(t, err, codes.NotFound)
	_, err = c.GetUser(ctx, &authv1.GetUserRequest{Key: &authv1.GetUserRequest_Id{Id: "missing"}})
	wantCode(t, err, codes.NotFound)

	if _, err := c.CreateAccount(ctx, &authv1.CreateAccountRequest{Id: "a1", UserId: "u3", AccountId: "u3", ProviderId: "magic-link"}); err != nil {
		t.Fatal(err)
	}
	accts, err := c.ListAccounts(ctx, &authv1.ListAccountsRequest{UserId: "u3"})
	if err != nil || len(accts.Accounts) != 1 || accts.Accounts[0].ProviderId != "magic-link" || accts.Accounts[0].AccessTokenExpiresAt != nil {
		t.Fatalf("accounts = %+v, %v", accts, err)
	}
}

func TestSessionUpdateAndDelete(t *testing.T) {
	ctx := context.Background()
	c := testdb.AuthStoreClient(t, testdb.Pool(t, testdb.Start(t)))

	for _, s := range []struct{ id, token string }{{"s1", "t1"}, {"s2", "t2"}, {"s3", "t3"}} {
		if _, err := c.CreateSession(ctx, &authv1.CreateSessionRequest{Id: s.id, UserId: "bob", Token: s.token, ExpiresAt: later()}); err != nil {
			t.Fatal(err)
		}
	}
	exp := timestamppb.New(time.Now().Add(48 * time.Hour).Truncate(time.Second))
	upd, err := c.UpdateSession(ctx, &authv1.UpdateSessionRequest{Token: "t1", ExpiresAt: exp})
	if err != nil || !upd.Session.ExpiresAt.AsTime().Equal(exp.AsTime()) {
		t.Fatalf("update = %+v, %v", upd, err)
	}
	_, err = c.UpdateSession(ctx, &authv1.UpdateSessionRequest{Token: "nope", ExpiresAt: exp})
	wantCode(t, err, codes.NotFound)

	if res, err := c.DeleteSession(ctx, &authv1.DeleteSessionRequest{Key: &authv1.DeleteSessionRequest_Token{Token: "t1"}}); err != nil || res.GetDeleted() != 1 {
		t.Fatalf("delete by token = %+v, %v", res, err)
	}
	if res, err := c.DeleteSession(ctx, &authv1.DeleteSessionRequest{Key: &authv1.DeleteSessionRequest_Id{Id: "s2"}}); err != nil || res.GetDeleted() != 1 {
		t.Fatalf("delete by id = %+v, %v", res, err)
	}
	list, err := c.ListSessions(ctx, &authv1.ListSessionsRequest{UserId: "bob"})
	if err != nil || len(list.Sessions) != 1 || list.Sessions[0].Id != "s3" {
		t.Fatalf("sessions = %+v, %v", list, err)
	}
	if res, err := c.DeleteUserSessions(ctx, &authv1.DeleteUserSessionsRequest{UserId: "bob"}); err != nil || res.GetDeleted() != 1 {
		t.Fatalf("delete user sessions = %+v, %v", res, err)
	}
	list, err = c.ListSessions(ctx, &authv1.ListSessionsRequest{UserId: "bob"})
	if err != nil || len(list.Sessions) != 0 {
		t.Fatalf("sessions = %+v, %v", list, err)
	}
}

type fakeLimiter struct{ email, ip string }

func (f *fakeLimiter) Allow(_ context.Context, email, ip string) bool {
	f.email, f.ip = email, ip
	return ip != "6.6.6.6"
}

func TestCheckEmailRateLimitUsesClientIP(t *testing.T) {
	pool := testdb.Pool(t, testdb.Start(t))
	l := &fakeLimiter{}
	c := testdb.AuthStoreClientWithLimiter(t, pool, l)
	ctx := metadata.AppendToOutgoingContext(context.Background(), session.HeaderClientIP, "5.5.5.5")
	r, err := c.CheckEmailRateLimit(ctx, &authv1.CheckEmailRateLimitRequest{Email: "a@example.com"})
	if err != nil || !r.Allowed || l.email != "a@example.com" || l.ip != "5.5.5.5" {
		t.Fatalf("resp = %v, err = %v, limiter = %+v", r, err, l)
	}
	ctx = metadata.AppendToOutgoingContext(context.Background(), session.HeaderClientIP, "6.6.6.6")
	if r, err = c.CheckEmailRateLimit(ctx, &authv1.CheckEmailRateLimitRequest{Email: "a@example.com"}); err != nil || r.Allowed {
		t.Fatalf("resp = %v, err = %v", r, err)
	}
	if _, err = c.CheckEmailRateLimit(context.Background(), &authv1.CheckEmailRateLimitRequest{Email: "not-an-email"}); status.Code(err) != codes.InvalidArgument {
		t.Fatalf("err = %v", err)
	}
	if r, err = c.CheckEmailRateLimit(context.Background(), &authv1.CheckEmailRateLimitRequest{Email: "a@example.com"}); err != nil || !r.Allowed || l.ip != "" {
		t.Fatalf("no ip: resp = %v, err = %v, ip = %q", r, err, l.ip)
	}
}

func TestCheckEmailRateLimitNilLimiterDenies(t *testing.T) {
	pool := testdb.Pool(t, testdb.Start(t))
	c := testdb.AuthStoreClient(t, pool)
	r, err := c.CheckEmailRateLimit(context.Background(), &authv1.CheckEmailRateLimitRequest{Email: "a@example.com"})
	if err != nil || r.Allowed {
		t.Fatalf("resp = %v, err = %v", r, err)
	}
}

func TestConcurrentVerificationDeleteConsumesOnce(t *testing.T) {
	ctx := context.Background()
	c := testdb.AuthStoreClient(t, testdb.Pool(t, testdb.Start(t)))

	if _, err := c.CreateVerification(ctx, &authv1.CreateVerificationRequest{
		Id: "v-once", Identifier: "magic-link:once", Value: "payload", ExpiresAt: later(),
	}); err != nil {
		t.Fatal(err)
	}

	const callers = 8
	deleted := make([]int64, callers)
	errs := make([]error, callers)
	var wg sync.WaitGroup
	for i := range callers {
		wg.Go(func() {
			res, err := c.DeleteVerification(ctx, &authv1.DeleteVerificationRequest{Key: &authv1.DeleteVerificationRequest_Id{Id: "v-once"}})
			deleted[i], errs[i] = res.GetDeleted(), err
		})
	}
	wg.Wait()

	var total int64
	for i := range callers {
		if errs[i] != nil {
			t.Fatal(errs[i])
		}
		total += deleted[i]
	}
	if total != 1 {
		t.Fatalf("deleted sum = %d, want exactly 1", total)
	}
}

func TestDeletesReportRemovedRows(t *testing.T) {
	ctx := context.Background()
	c := testdb.AuthStoreClient(t, testdb.Pool(t, testdb.Start(t)))

	res, err := c.DeleteVerification(ctx, &authv1.DeleteVerificationRequest{Key: &authv1.DeleteVerificationRequest_Identifier{Identifier: "missing"}})
	if err != nil || res.GetDeleted() != 0 {
		t.Fatalf("delete missing verification = %+v, %v", res, err)
	}
	sres, err := c.DeleteSession(ctx, &authv1.DeleteSessionRequest{Key: &authv1.DeleteSessionRequest_Token{Token: "missing"}})
	if err != nil || sres.GetDeleted() != 0 {
		t.Fatalf("delete missing session = %+v, %v", sres, err)
	}
}

func TestSweepRemovesOnlyExpiredRows(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	c := testdb.AuthStoreClient(t, pool)

	for _, s := range []struct{ id, token string }{{"s-live", "live"}, {"s-old", "old"}} {
		if _, err := c.CreateSession(ctx, &authv1.CreateSessionRequest{Id: s.id, UserId: "bob", Token: s.token, ExpiresAt: later()}); err != nil {
			t.Fatal(err)
		}
	}
	for _, id := range []string{"v-live", "v-old"} {
		if _, err := c.CreateVerification(ctx, &authv1.CreateVerificationRequest{Id: id, Identifier: id, Value: "x", ExpiresAt: later()}); err != nil {
			t.Fatal(err)
		}
	}
	for _, q := range []string{
		`UPDATE sessions SET expires_at = now() - interval '1 minute' WHERE id = 's-old'`,
		`UPDATE verifications SET expires_at = now() - interval '1 minute' WHERE id = 'v-old'`,
	} {
		if _, err := pool.Exec(ctx, q); err != nil {
			t.Fatal(err)
		}
	}

	authstore.NewStore(db.New(pool)).SweepOnce(ctx)

	var sessions, verifications []string
	for _, q := range []struct {
		sql string
		out *[]string
	}{{`SELECT id FROM sessions ORDER BY id`, &sessions}, {`SELECT id FROM verifications ORDER BY id`, &verifications}} {
		rows, err := pool.Query(ctx, q.sql)
		if err != nil {
			t.Fatal(err)
		}
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				t.Fatal(err)
			}
			*q.out = append(*q.out, id)
		}
		rows.Close()
	}
	if len(sessions) != 1 || sessions[0] != "s-live" {
		t.Fatalf("sessions after sweep = %v, want [s-live]", sessions)
	}
	if len(verifications) != 1 || verifications[0] != "v-live" {
		t.Fatalf("verifications after sweep = %v, want [v-live]", verifications)
	}
}
