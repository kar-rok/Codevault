//go:build integration

package wallet_test

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	walletv1 "github.com/Trol/Codevault/backend/gen/codevault/wallet/v1"
	"github.com/Trol/Codevault/backend/internal/ratelimit"
	"github.com/Trol/Codevault/backend/internal/testdb"
	"github.com/Trol/Codevault/backend/internal/testredis"
	"github.com/Trol/Codevault/backend/internal/wallet"
)

func inTx(t *testing.T, pool *pgxpool.Pool, fn func(pgx.Tx) error) error {
	t.Helper()
	return pgx.BeginFunc(context.Background(), pool, fn)
}

func balance(t *testing.T, pool *pgxpool.Pool, user string) int64 {
	t.Helper()
	var sum int64
	if err := pool.QueryRow(context.Background(),
		"SELECT COALESCE(sum(amount_cents), 0) FROM wallet_transactions WHERE user_id = $1", user).Scan(&sum); err != nil {
		t.Fatal(err)
	}
	return sum
}

func wantCode(t *testing.T, err error, want codes.Code) {
	t.Helper()
	if got := status.Code(err); got != want {
		t.Fatalf("code = %v (%v), want %v", got, err, want)
	}
}

func TestConcurrentDebitsNeverOverdraw(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	if err := inTx(t, pool, func(tx pgx.Tx) error {
		return wallet.Credit(ctx, tx, "alice", wallet.KindTopUp, 1000, "")
	}); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	errs := make([]error, 2)
	for i := range errs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			errs[i] = inTx(t, pool, func(tx pgx.Tx) error {
				return wallet.Debit(ctx, tx, "alice", 600, "ord-000000000001")
			})
		}()
	}
	wg.Wait()
	failed := 0
	for _, err := range errs {
		switch {
		case errors.Is(err, wallet.ErrInsufficientFunds):
			failed++
		case err != nil:
			t.Fatalf("debit: %v", err)
		}
	}
	if failed != 1 {
		t.Fatalf("%d debits failed, want exactly 1", failed)
	}
	if got := balance(t, pool, "alice"); got != 400 {
		t.Fatalf("balance = %d, want 400", got)
	}
}

func TestCreditAndDebitRefuseBadAmounts(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	for _, cents := range []int64{0, -5} {
		err := inTx(t, pool, func(tx pgx.Tx) error { return wallet.Credit(ctx, tx, "alice", wallet.KindRedeem, cents, "") })
		if !errors.Is(err, wallet.ErrInvalidAmount) {
			t.Errorf("Credit(%d) = %v, want ErrInvalidAmount", cents, err)
		}
		err = inTx(t, pool, func(tx pgx.Tx) error { return wallet.Debit(ctx, tx, "alice", cents, "") })
		if !errors.Is(err, wallet.ErrInvalidAmount) {
			t.Errorf("Debit(%d) = %v, want ErrInvalidAmount", cents, err)
		}
	}
	err := inTx(t, pool, func(tx pgx.Tx) error { return wallet.Credit(ctx, tx, "alice", wallet.KindPurchase, 100, "") })
	if !errors.Is(err, wallet.ErrInvalidKind) {
		t.Errorf("Credit(purchase) = %v, want ErrInvalidKind", err)
	}
	err = inTx(t, pool, func(tx pgx.Tx) error { return wallet.Credit(ctx, tx, "ghost", wallet.KindRedeem, 100, "") })
	if !errors.Is(err, wallet.ErrUnknownUser) {
		t.Errorf("Credit(unknown user) = %v, want ErrUnknownUser", err)
	}
	if got := balance(t, pool, "alice"); got != 0 {
		t.Fatalf("balance = %d, want 0", got)
	}
}

type fixture struct {
	pool *pgxpool.Pool
	c    walletv1.WalletServiceClient
	ctx  context.Context
}

func newFixture(t *testing.T, limiter wallet.Limiter) fixture {
	t.Helper()
	pool := testdb.Pool(t, testdb.Start(t))
	c := testdb.WalletClient(t, pool, limiter)
	ctx := testdb.WithSession(context.Background(), testdb.NewSession(t, pool, "alice", time.Hour))
	return fixture{pool: pool, c: c, ctx: ctx}
}

func redeemLimiter(t *testing.T) *ratelimit.Window {
	t.Helper()
	return ratelimit.NewWindow(testredis.Start(t), wallet.RedeemLimitPrefix, wallet.RedeemLimit, wallet.RedeemWindow)
}

func TestRedeemCreditsOnce(t *testing.T) {
	f := newFixture(t, redeemLimiter(t))
	res, err := f.c.Redeem(f.ctx, &walletv1.RedeemRequest{Code: " codevault-5 "})
	if err != nil {
		t.Fatal(err)
	}
	if res.CreditedCents != 500 || res.BalanceCents != 500 {
		t.Fatalf("redeem = %+v", res)
	}
	for _, code := range []string{"CODEVAULT-5", "NOPE-1"} {
		_, err = f.c.Redeem(f.ctx, &walletv1.RedeemRequest{Code: code})
		wantCode(t, err, codes.InvalidArgument)
		if status.Convert(err).Message() != "code not valid" {
			t.Fatalf("%s: message = %q", code, status.Convert(err).Message())
		}
	}
	bal, err := f.c.GetBalance(f.ctx, &walletv1.GetBalanceRequest{})
	if err != nil || bal.BalanceCents != 500 {
		t.Fatalf("balance = %+v, %v", bal, err)
	}
}

func TestConcurrentRedeemCreditsOnce(t *testing.T) {
	f := newFixture(t, redeemLimiter(t))
	var wg sync.WaitGroup
	for range 4 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, _ = f.c.Redeem(f.ctx, &walletv1.RedeemRequest{Code: "CODEVAULT-10"})
		}()
	}
	wg.Wait()
	if got := balance(t, f.pool, "alice"); got != 1000 {
		t.Fatalf("balance = %d, want 1000", got)
	}
}

func TestRedeemRateLimited(t *testing.T) {
	f := newFixture(t, redeemLimiter(t))
	for i := 1; i <= 5; i++ {
		_, err := f.c.Redeem(f.ctx, &walletv1.RedeemRequest{Code: "WRONG"})
		wantCode(t, err, codes.InvalidArgument)
	}
	_, err := f.c.Redeem(f.ctx, &walletv1.RedeemRequest{Code: "WELCOME-2026"})
	wantCode(t, err, codes.ResourceExhausted)
	if got := balance(t, f.pool, "alice"); got != 0 {
		t.Fatalf("balance = %d after a limited redeem", got)
	}
}

func TestRedeemRefusedWhenRedisDown(t *testing.T) {
	rdb := testredis.Start(t)
	f := newFixture(t, ratelimit.NewWindow(rdb, wallet.RedeemLimitPrefix, wallet.RedeemLimit, wallet.RedeemWindow))
	if err := rdb.Close(); err != nil {
		t.Fatal(err)
	}
	_, err := f.c.Redeem(f.ctx, &walletv1.RedeemRequest{Code: "CODEVAULT-5"})
	wantCode(t, err, codes.Unavailable)
	if got := balance(t, f.pool, "alice"); got != 0 {
		t.Fatalf("balance = %d with the limiter down", got)
	}
}

func TestAnonymousCallsRefused(t *testing.T) {
	f := newFixture(t, redeemLimiter(t))
	ctx := context.Background()
	_, err := f.c.GetBalance(ctx, &walletv1.GetBalanceRequest{})
	wantCode(t, err, codes.Unauthenticated)
	_, err = f.c.ListTransactions(ctx, &walletv1.ListTransactionsRequest{})
	wantCode(t, err, codes.Unauthenticated)
	_, err = f.c.Redeem(ctx, &walletv1.RedeemRequest{Code: "CODEVAULT-5"})
	wantCode(t, err, codes.Unauthenticated)
}

func TestListTransactionsPagesAndFilters(t *testing.T) {
	f := newFixture(t, redeemLimiter(t))
	ctx := context.Background()
	if err := inTx(t, f.pool, func(tx pgx.Tx) error {
		for i := range 24 {
			if err := wallet.Credit(ctx, tx, "alice", wallet.KindTopUp, int64(100+i), ""); err != nil {
				return err
			}
		}
		if err := wallet.Credit(ctx, tx, "alice", wallet.KindCashback, 39, "ord-000000000001"); err != nil {
			return err
		}
		return wallet.Credit(ctx, tx, "bob", wallet.KindCashback, 7, "")
	}); err != nil {
		t.Fatal(err)
	}
	first, err := f.c.ListTransactions(f.ctx, &walletv1.ListTransactionsRequest{})
	if err != nil {
		t.Fatal(err)
	}
	if len(first.Transactions) != wallet.PageSize || first.NextCursor == "" {
		t.Fatalf("first page: %d rows, cursor %q", len(first.Transactions), first.NextCursor)
	}
	second, err := f.c.ListTransactions(f.ctx, &walletv1.ListTransactionsRequest{Cursor: first.NextCursor})
	if err != nil {
		t.Fatal(err)
	}
	if len(second.Transactions) != 5 || second.NextCursor != "" {
		t.Fatalf("second page: %d rows, cursor %q", len(second.Transactions), second.NextCursor)
	}
	seen := map[string]bool{}
	for _, tx := range append(first.Transactions, second.Transactions...) {
		if seen[tx.Id] {
			t.Fatalf("row %s listed twice", tx.Id)
		}
		seen[tx.Id] = true
	}
	cash, err := f.c.ListTransactions(f.ctx, &walletv1.ListTransactionsRequest{Kind: walletv1.TransactionKind_TRANSACTION_KIND_CASHBACK})
	if err != nil {
		t.Fatal(err)
	}
	if len(cash.Transactions) != 1 || cash.Transactions[0].AmountCents != 39 || cash.Transactions[0].OrderId != "ord-000000000001" {
		t.Fatalf("cashback rows = %+v", cash.Transactions)
	}
	bal, err := f.c.GetBalance(f.ctx, &walletv1.GetBalanceRequest{})
	if err != nil || bal.CashbackCents != 39 {
		t.Fatalf("balance = %+v, %v", bal, err)
	}
	for _, bad := range []string{"bm90LWEtY3Vyc29y", "AAAA", "x"} {
		_, err = f.c.ListTransactions(f.ctx, &walletv1.ListTransactionsRequest{Cursor: bad})
		wantCode(t, err, codes.InvalidArgument)
	}
}
