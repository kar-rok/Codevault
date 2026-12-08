//go:build integration

package sqli_test

import (
	"context"
	"fmt"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/proto"

	authv1 "github.com/Trol/Codevault/backend/gen/codevault/auth/v1"
	"github.com/Trol/Codevault/backend/internal/testdb"
)

// accountCounts covers every table the account-panel RPCs write.
func accountCounts(ctx context.Context, t *testing.T, pool *pgxpool.Pool) [7]int64 {
	t.Helper()
	var c [7]int64
	if err := pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM users), (SELECT count(*) FROM accounts),
		(SELECT count(*) FROM two_factors), (SELECT count(*) FROM wallet_transactions),
		(SELECT count(*) FROM redeem_code_uses), (SELECT count(*) FROM support_tickets),
		(SELECT count(*) FROM ticket_messages)`).
		Scan(&c[0], &c[1], &c[2], &c[3], &c[4], &c[5], &c[6]); err != nil {
		t.Fatal(err)
	}
	return c
}

func okOr(t *testing.T, name, p string, err error, allowed ...codes.Code) {
	t.Helper()
	code := status.Code(err)
	if code == codes.OK {
		return
	}
	for _, a := range allowed {
		if code == a {
			return
		}
	}
	t.Errorf("%s %q: code = %v, want OK or %v", name, p, code, allowed)
}

// TestSQLInjectionAuthAccountQueries feeds every payload to the account and
// two-factor RPCs: lookups find nothing, guarded writes change nothing, and
// stored secrets come back verbatim.
func TestSQLInjectionAuthAccountQueries(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	c := testdb.AuthStoreClient(t, pool)
	if _, err := c.CreateAccount(ctx, &authv1.CreateAccountRequest{Id: "keep", UserId: "bob", AccountId: "gh-1", ProviderId: "github"}); err != nil {
		t.Fatal(err)
	}
	if _, err := c.CreateTwoFactor(ctx, &authv1.CreateTwoFactorRequest{Id: "keep", UserId: "bob", Secret: "s", BackupCodes: "b"}); err != nil {
		t.Fatal(err)
	}
	before := accountCounts(ctx, t, pool)

	for _, p := range payloads {
		res, err := c.FindAccountsByProvider(ctx, &authv1.FindAccountsByProviderRequest{ProviderId: "github", AccountId: p})
		okOr(t, "FindAccountsByProvider.account_id", p, err, codes.InvalidArgument)
		if err == nil && len(res.Accounts) != 0 {
			t.Errorf("FindAccountsByProvider.account_id %q: found %d accounts", p, len(res.Accounts))
		}
		_, err = c.FindAccountsByProvider(ctx, &authv1.FindAccountsByProviderRequest{ProviderId: p, AccountId: "gh-1"})
		okOr(t, "FindAccountsByProvider.provider_id", p, err, codes.InvalidArgument)

		_, err = c.GetTwoFactor(ctx, &authv1.GetTwoFactorRequest{Id: "keep", Guard: &authv1.TwoFactorGuard{BackupCodes: proto.String(p)}})
		if code := status.Code(err); code != codes.NotFound && code != codes.InvalidArgument {
			t.Errorf("GetTwoFactor.guard.backup_codes %q: code = %v", p, code)
		}
		_, err = c.UpdateTwoFactor(ctx, &authv1.UpdateTwoFactorRequest{
			Id: "keep", Guard: &authv1.TwoFactorGuard{BackupCodes: proto.String(p)}, BackupCodes: proto.String("pwned"),
		})
		if code := status.Code(err); code != codes.NotFound && code != codes.InvalidArgument {
			t.Errorf("UpdateTwoFactor.guard.backup_codes %q: code = %v", p, code)
		}
		_, err = c.GetTwoFactorByUser(ctx, &authv1.GetTwoFactorByUserRequest{UserId: p})
		if code := status.Code(err); code != codes.NotFound && code != codes.InvalidArgument {
			t.Errorf("GetTwoFactorByUser.user_id %q: code = %v", p, code)
		}
		_, err = c.UpdateAccount(ctx, &authv1.UpdateAccountRequest{Id: p, AccessToken: proto.String("pwned")})
		if code := status.Code(err); code != codes.NotFound && code != codes.InvalidArgument {
			t.Errorf("UpdateAccount.id %q: code = %v", p, code)
		}
		_, err = c.GetAccount(ctx, &authv1.GetAccountRequest{Id: p})
		if code := status.Code(err); code != codes.NotFound && code != codes.InvalidArgument {
			t.Errorf("GetAccount.id %q: code = %v", p, code)
		}
		_, err = c.DeleteAccount(ctx, &authv1.DeleteAccountRequest{Id: p})
		okOr(t, "DeleteAccount.id", p, err, codes.InvalidArgument)
		_, err = c.DeleteTwoFactor(ctx, &authv1.DeleteTwoFactorRequest{UserId: p})
		okOr(t, "DeleteTwoFactor.user_id", p, err, codes.InvalidArgument)
		_, err = c.DeleteDemoUser(ctx, &authv1.DeleteDemoUserRequest{UserId: p})
		okOr(t, "DeleteDemoUser.user_id", p, err, codes.InvalidArgument)
		_, err = c.ProvisionDemoUser(ctx, &authv1.ProvisionDemoUserRequest{UserId: p})
		okOr(t, "ProvisionDemoUser.user_id", p, err, codes.InvalidArgument)
	}
	if after := accountCounts(ctx, t, pool); after != before {
		t.Errorf("row counts changed: %v -> %v", before, after)
	}
	var codesCol string
	if err := pool.QueryRow(ctx, "SELECT backup_codes FROM two_factors WHERE id = 'keep'").Scan(&codesCol); err != nil || codesCol != "b" {
		t.Errorf("guarded row changed: %q, %v", codesCol, err)
	}

	for i, p := range payloads {
		id := fmt.Sprintf("sqli-tf-%d", i)
		user := fmt.Sprintf("sqli-u-%d", i)
		if _, err := pool.Exec(ctx, "INSERT INTO users (id, name, email) VALUES ($1, 'n', $1 || '@example.com')", user); err != nil {
			t.Fatal(err)
		}
		for _, field := range []string{"secret", "backup_codes"} {
			req := &authv1.CreateTwoFactorRequest{Id: id + field, UserId: user, Secret: "s", BackupCodes: "b"}
			if field == "secret" {
				req.Secret = p
			} else {
				req.BackupCodes = p
			}
			_, err := c.CreateTwoFactor(ctx, req)
			if status.Code(err) == codes.InvalidArgument {
				continue
			}
			if err != nil {
				t.Errorf("CreateTwoFactor.%s %q: %v", field, p, err)
				continue
			}
			var got string
			if err := pool.QueryRow(ctx, "SELECT "+field+" FROM two_factors WHERE id = $1", id+field).Scan(&got); err != nil || got != p {
				t.Errorf("CreateTwoFactor.%s %q: stored %q, %v", field, p, got, err)
			}
		}
	}
}
