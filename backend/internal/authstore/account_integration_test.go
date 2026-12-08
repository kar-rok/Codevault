//go:build integration

package authstore_test

import (
	"context"
	"testing"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	authv1 "github.com/Trol/Codevault/backend/gen/codevault/auth/v1"
	"github.com/Trol/Codevault/backend/internal/testdb"
)

func TestUserTwoFactorAndDemoFields(t *testing.T) {
	ctx := context.Background()
	c := testdb.AuthStoreClient(t, testdb.Pool(t, testdb.Start(t)))
	expires := timestamppb.New(time.Now().Add(24 * time.Hour).Truncate(time.Microsecond))
	created, err := c.CreateUser(ctx, &authv1.CreateUserRequest{
		Id: "demo1", Name: "Test user", Email: "demo-0123456789abcdef@demo.codevault.invalid", DemoExpiresAt: expires,
	})
	if err != nil {
		t.Fatal(err)
	}
	if !created.User.DemoExpiresAt.AsTime().Equal(expires.AsTime()) || created.User.TwoFactorEnabled {
		t.Fatalf("created = %+v", created.User)
	}
	updated, err := c.UpdateUser(ctx, &authv1.UpdateUserRequest{Id: "demo1", TwoFactorEnabled: proto.Bool(true)})
	if err != nil {
		t.Fatal(err)
	}
	if !updated.User.TwoFactorEnabled || updated.User.Name != "Test user" {
		t.Fatalf("updated = %+v", updated.User)
	}
	real, err := c.GetUser(ctx, &authv1.GetUserRequest{Key: &authv1.GetUserRequest_Id{Id: "alice"}})
	if err != nil {
		t.Fatal(err)
	}
	if real.User.DemoExpiresAt != nil {
		t.Fatalf("real user has demo expiry %v", real.User.DemoExpiresAt)
	}
}

func TestAccountsByProviderUpdateDelete(t *testing.T) {
	ctx := context.Background()
	c := testdb.AuthStoreClient(t, testdb.Pool(t, testdb.Start(t)))
	if _, err := c.CreateAccount(ctx, &authv1.CreateAccountRequest{
		Id: "a1", UserId: "alice", AccountId: "gh-42", ProviderId: "github", AccessToken: "old",
	}); err != nil {
		t.Fatal(err)
	}
	found, err := c.FindAccountsByProvider(ctx, &authv1.FindAccountsByProviderRequest{ProviderId: "github", AccountId: "gh-42"})
	if err != nil {
		t.Fatal(err)
	}
	if len(found.Accounts) != 1 || found.Accounts[0].UserId != "alice" {
		t.Fatalf("found = %+v", found.Accounts)
	}
	none, err := c.FindAccountsByProvider(ctx, &authv1.FindAccountsByProviderRequest{ProviderId: "google", AccountId: "gh-42"})
	if err != nil || len(none.Accounts) != 0 {
		t.Fatalf("other provider = %+v, %v", none, err)
	}

	byID, err := c.GetAccount(ctx, &authv1.GetAccountRequest{Id: "a1"})
	if err != nil || byID.Account.ProviderId != "github" {
		t.Fatalf("by id = %+v, %v", byID, err)
	}
	_, err = c.GetAccount(ctx, &authv1.GetAccountRequest{Id: "nope"})
	wantCode(t, err, codes.NotFound)

	updated, err := c.UpdateAccount(ctx, &authv1.UpdateAccountRequest{Id: "a1", AccessToken: proto.String("new"), Scope: proto.String("read:user")})
	if err != nil {
		t.Fatal(err)
	}
	if updated.Account.AccessToken != "new" || updated.Account.Scope != "read:user" || updated.Account.AccountId != "gh-42" {
		t.Fatalf("updated = %+v", updated.Account)
	}
	_, err = c.UpdateAccount(ctx, &authv1.UpdateAccountRequest{Id: "nope", AccessToken: proto.String("x")})
	wantCode(t, err, codes.NotFound)

	del, err := c.DeleteAccount(ctx, &authv1.DeleteAccountRequest{Id: "a1"})
	if err != nil || del.Deleted != 1 {
		t.Fatalf("delete = %+v, %v", del, err)
	}
	again, err := c.DeleteAccount(ctx, &authv1.DeleteAccountRequest{Id: "a1"})
	if err != nil || again.Deleted != 0 {
		t.Fatalf("delete again = %+v, %v", again, err)
	}
}

func TestTwoFactorRows(t *testing.T) {
	ctx := context.Background()
	c := testdb.AuthStoreClient(t, testdb.Pool(t, testdb.Start(t)))
	if _, err := c.CreateTwoFactor(ctx, &authv1.CreateTwoFactorRequest{
		Id: "tf1", UserId: "alice", Secret: "enc-secret", BackupCodes: "enc-codes",
	}); err != nil {
		t.Fatal(err)
	}
	_, err := c.CreateTwoFactor(ctx, &authv1.CreateTwoFactorRequest{Id: "tf2", UserId: "ghost", Secret: "s", BackupCodes: "b"})
	wantCode(t, err, codes.NotFound)

	byUser, err := c.GetTwoFactorByUser(ctx, &authv1.GetTwoFactorByUserRequest{UserId: "alice"})
	if err != nil {
		t.Fatal(err)
	}
	if byUser.TwoFactor.Id != "tf1" || byUser.TwoFactor.Verified || byUser.TwoFactor.Secret != "enc-secret" {
		t.Fatalf("by user = %+v", byUser.TwoFactor)
	}
	_, err = c.GetTwoFactorByUser(ctx, &authv1.GetTwoFactorByUserRequest{UserId: "bob"})
	wantCode(t, err, codes.NotFound)

	t.Run("guarded backup code swap happens once", func(t *testing.T) {
		swap := &authv1.UpdateTwoFactorRequest{
			Id: "tf1", Guard: &authv1.TwoFactorGuard{BackupCodes: proto.String("enc-codes")}, BackupCodes: proto.String("enc-codes-2"),
		}
		if _, err := c.UpdateTwoFactor(ctx, swap); err != nil {
			t.Fatal(err)
		}
		_, err := c.UpdateTwoFactor(ctx, swap)
		wantCode(t, err, codes.NotFound)
		_, err = c.GetTwoFactor(ctx, &authv1.GetTwoFactorRequest{Id: "tf1", Guard: &authv1.TwoFactorGuard{BackupCodes: proto.String("enc-codes")}})
		wantCode(t, err, codes.NotFound)
	})

	t.Run("failure counter increments and locks", func(t *testing.T) {
		for i := 1; i <= 3; i++ {
			res, err := c.UpdateTwoFactor(ctx, &authv1.UpdateTwoFactorRequest{Id: "tf1", FailedVerificationIncrement: 1})
			if err != nil {
				t.Fatal(err)
			}
			if res.TwoFactor.FailedVerificationCount != int32(i) {
				t.Fatalf("count = %d, want %d", res.TwoFactor.FailedVerificationCount, i)
			}
		}
		lockAt := timestamppb.New(time.Now().Add(time.Minute))
		_, err := c.UpdateTwoFactor(ctx, &authv1.UpdateTwoFactorRequest{
			Id: "tf1", Guard: &authv1.TwoFactorGuard{MinFailedVerificationCount: proto.Int32(10)}, LockedUntil: lockAt,
		})
		wantCode(t, err, codes.NotFound)
		locked, err := c.UpdateTwoFactor(ctx, &authv1.UpdateTwoFactorRequest{
			Id: "tf1", Guard: &authv1.TwoFactorGuard{MinFailedVerificationCount: proto.Int32(3)}, LockedUntil: lockAt,
		})
		if err != nil || locked.TwoFactor.LockedUntil == nil {
			t.Fatalf("lock = %+v, %v", locked, err)
		}
		_, err = c.UpdateTwoFactor(ctx, &authv1.UpdateTwoFactorRequest{
			Id: "tf1", Guard: &authv1.TwoFactorGuard{LockedUntilNotAfter: timestamppb.Now()},
			FailedVerificationCount: proto.Int32(0), ClearLockedUntil: true,
		})
		wantCode(t, err, codes.NotFound)
		reset, err := c.UpdateTwoFactor(ctx, &authv1.UpdateTwoFactorRequest{
			Id: "tf1", FailedVerificationCount: proto.Int32(0), ClearLockedUntil: true, Verified: proto.Bool(true),
		})
		if err != nil {
			t.Fatal(err)
		}
		if reset.TwoFactor.FailedVerificationCount != 0 || reset.TwoFactor.LockedUntil != nil || !reset.TwoFactor.Verified {
			t.Fatalf("reset = %+v", reset.TwoFactor)
		}
	})

	del, err := c.DeleteTwoFactor(ctx, &authv1.DeleteTwoFactorRequest{UserId: "alice"})
	if err != nil || del.Deleted != 1 {
		t.Fatalf("delete = %+v, %v", del, err)
	}
}
