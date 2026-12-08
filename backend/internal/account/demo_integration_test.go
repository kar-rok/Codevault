//go:build integration

package account_test

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	authv1 "github.com/Trol/Codevault/backend/gen/codevault/auth/v1"
	"github.com/Trol/Codevault/backend/internal/account"
	"github.com/Trol/Codevault/backend/internal/authstore"
	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/testdb"
)

func addDemoUser(t *testing.T, pool *pgxpool.Pool, id string, expiresIn time.Duration) {
	t.Helper()
	if _, err := pool.Exec(context.Background(),
		`INSERT INTO users (id, name, email, demo_expires_at) VALUES ($1, 'Test user', $1 || '@demo.codevault.invalid', now() + $2::interval)`,
		id, fmt.Sprintf("%d seconds", int(expiresIn.Seconds()))); err != nil {
		t.Fatal(err)
	}
}

func count(t *testing.T, pool *pgxpool.Pool, query string, args ...any) int {
	t.Helper()
	var n int
	if err := pool.QueryRow(context.Background(), query, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestProvisionDemoUser(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	c := testdb.AuthStoreClient(t, pool)
	addDemoUser(t, pool, "demo1", time.Hour)
	for range 2 {
		if _, err := c.ProvisionDemoUser(ctx, &authv1.ProvisionDemoUserRequest{UserId: "demo1"}); err != nil {
			t.Fatal(err)
		}
	}
	if n := count(t, pool, "SELECT COALESCE(sum(amount_cents), 0) FROM wallet_transactions WHERE user_id = 'demo1' AND kind = 'redeem'"); n != account.DemoStartingCreditCents {
		t.Fatalf("demo credit = %d, want %d once", n, account.DemoStartingCreditCents)
	}
	if n := count(t, pool, "SELECT count(*) FROM support_tickets WHERE user_id = 'demo1'"); n != 1 {
		t.Fatalf("demo tickets = %d, want 1", n)
	}
	if _, err := c.ProvisionDemoUser(ctx, &authv1.ProvisionDemoUserRequest{UserId: "alice"}); err != nil {
		t.Fatal(err)
	}
	if n := count(t, pool, "SELECT count(*) FROM wallet_transactions WHERE user_id = 'alice'"); n != 0 {
		t.Fatalf("real user got %d demo credits", n)
	}
}

func TestDeleteDemoUserOnlyDeletesDemoUsers(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	c := testdb.AuthStoreClient(t, pool)
	addDemoUser(t, pool, "demo1", time.Hour)
	raw := testdb.NewSession(t, pool, "demo1", time.Hour)
	res, err := c.DeleteDemoUser(ctx, &authv1.DeleteDemoUserRequest{UserId: "demo1"})
	if err != nil || res.Deleted != 1 {
		t.Fatalf("delete demo = %+v, %v", res, err)
	}
	if _, ok, err := authstore.NewStore(db.New(pool)).LookupSession(ctx, raw); ok || err != nil {
		t.Fatalf("deleted demo user's session still resolves: ok=%v err=%v", ok, err)
	}
	res, err = c.DeleteDemoUser(ctx, &authv1.DeleteDemoUserRequest{UserId: "alice"})
	if err != nil || res.Deleted != 0 {
		t.Fatalf("delete real = %+v, %v", res, err)
	}
	if n := count(t, pool, "SELECT count(*) FROM users WHERE id = 'alice'"); n != 1 {
		t.Fatal("real user deleted")
	}
}

func TestSweepDeletesOnlyExpiredDemoUsersAfterReleasingKeys(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	addDemoUser(t, pool, "expired1", -time.Minute)
	addDemoUser(t, pool, "expired2", -time.Hour)
	addDemoUser(t, pool, "fresh", time.Hour)
	demos := account.NewDemoUsers(pool, time.Now)
	if err := demos.Provision(ctx, "expired1"); err != nil {
		t.Fatal(err)
	}
	raw := testdb.NewSession(t, pool, "expired1", time.Hour)

	var released []string
	release := func(ctx context.Context, tx pgx.Tx, userID string) error {
		var n int
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM users WHERE id = $1", userID).Scan(&n); err != nil {
			return err
		}
		if n != 1 {
			return errors.New("released after the user was deleted")
		}
		released = append(released, userID)
		return nil
	}
	n, err := account.SweepExpired(ctx, pool, release)
	if err != nil || n != 2 {
		t.Fatalf("sweep = %d, %v; want 2", n, err)
	}
	if len(released) != 2 {
		t.Fatalf("released = %v", released)
	}
	if got := count(t, pool, "SELECT count(*) FROM users WHERE id IN ('expired1', 'expired2', 'fresh', 'alice', 'bob')"); got != 3 {
		t.Fatalf("%d users left, want fresh, alice and bob", got)
	}
	if got := count(t, pool, "SELECT count(*) FROM wallet_transactions WHERE user_id = 'expired1'"); got != 0 {
		t.Fatalf("expired user's wallet rows survived: %d", got)
	}
	if _, ok, err := authstore.NewStore(db.New(pool)).LookupSession(ctx, raw); ok || err != nil {
		t.Fatalf("expired demo session still resolves: ok=%v err=%v", ok, err)
	}

	failing := func(context.Context, pgx.Tx, string) error { return errors.New("boom") }
	addDemoUser(t, pool, "expired3", -time.Minute)
	if _, err := account.SweepExpired(ctx, pool, failing); err == nil {
		t.Fatal("sweep ignored a release failure")
	}
	if got := count(t, pool, "SELECT count(*) FROM users WHERE id = 'expired3'"); got != 1 {
		t.Fatal("user deleted although its keys were not released")
	}
}

// Payments lock an order, then its user. Delete must take the same order, or
// a payment racing a demo sign-out deadlocks: while a payment holds the
// order, Delete waits without having locked the user.
func TestDeleteDemoUserLocksOrdersBeforeTheUser(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	addDemoUser(t, pool, "racer", time.Hour)
	if _, err := pool.Exec(ctx, `INSERT INTO orders (public_id, buyer_email, user_id, access_token_hash, method,
		subtotal_cents, fee_cents, total_cents) VALUES ('o-racer0000000', 'a@b.c', 'racer', '\x01', 'card', 100, 0, 100)`); err != nil {
		t.Fatal(err)
	}
	payment, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer payment.Rollback(ctx)
	if _, err := payment.Exec(ctx, "SELECT 1 FROM orders WHERE public_id = 'o-racer0000000' FOR UPDATE"); err != nil {
		t.Fatal(err)
	}

	done := make(chan error, 1)
	go func() {
		_, err := account.NewDemoUsers(pool, time.Now).Delete(ctx, "racer")
		done <- err
	}()
	time.Sleep(300 * time.Millisecond) // let Delete reach the order lock

	// The payment's next step: lock the user. Delete must not hold it.
	if _, err := payment.Exec(ctx, "SET LOCAL lock_timeout = '2s'"); err != nil {
		t.Fatal(err)
	}
	if _, err := payment.Exec(ctx, "SELECT 1 FROM users WHERE id = 'racer' FOR UPDATE"); err != nil {
		t.Fatalf("payment could not lock the user while Delete waited: %v", err)
	}
	if err := payment.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if err := <-done; err != nil {
		t.Fatalf("delete: %v", err)
	}
	if got := count(t, pool, "SELECT count(*) FROM users WHERE id = 'racer'"); got != 0 {
		t.Fatal("demo user not deleted")
	}
}

func TestDemoProvisionCreatesSampleOrders(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	addDemoUser(t, pool, "demo1", time.Hour)
	demos := account.NewDemoUsers(pool, time.Now)
	for range 2 {
		if err := demos.Provision(ctx, "demo1"); err != nil {
			t.Fatal(err)
		}
	}
	if n := count(t, pool, "SELECT count(*) FROM orders WHERE user_id = 'demo1' AND status = 'fulfilled' AND method = 'wallet'"); n != len(account.DemoSampleSlugs) {
		t.Fatalf("sample orders = %d, want %d", n, len(account.DemoSampleSlugs))
	}
	const userKeys = `FROM keys k JOIN order_items oi ON oi._id = k.order_item_id
		JOIN orders o ON o._id = oi.order_id JOIN key_stock ks ON ks._id = k.stock_id WHERE o.user_id = 'demo1'`
	if n := count(t, pool, "SELECT count(*) "+userKeys+" AND ks.state = 'sold'"); n != 3 {
		t.Fatalf("sold sample keys = %d, want 3", n)
	}
	if n := count(t, pool, "SELECT count(*) "+userKeys+" AND k.state = 'revealed'"); n != 1 {
		t.Fatalf("revealed sample keys = %d, want 1", n)
	}
	if n := count(t, pool, "SELECT count(*) FROM wallet_transactions WHERE user_id = 'demo1' AND kind <> 'redeem'"); n != 0 {
		t.Fatalf("sample orders moved the wallet: %d rows", n)
	}
	unrevealedStock := func() []string {
		rows, err := pool.Query(ctx, "SELECT ks._id::text "+userKeys+" AND k.state = 'unrevealed'")
		if err != nil {
			t.Fatal(err)
		}
		ids, err := pgx.CollectRows(rows, pgx.RowTo[string])
		if err != nil {
			t.Fatal(err)
		}
		return ids
	}()
	if len(unrevealedStock) != 2 {
		t.Fatalf("unrevealed sample keys = %d, want 2", len(unrevealedStock))
	}

	if n, err := demos.Delete(ctx, "demo1"); err != nil || n != 1 {
		t.Fatalf("delete = %d, %v", n, err)
	}
	if n := count(t, pool, "SELECT count(*) FROM orders WHERE user_id = 'demo1'"); n != 0 {
		t.Fatalf("deleted demo user still owns %d orders", n)
	}
	if n := count(t, pool, "SELECT count(*) FROM key_stock WHERE _id::text = ANY($1) AND state = 'available'", unrevealedStock); n != 2 {
		t.Fatalf("returned sample stock = %d, want 2 back on sale", n)
	}
}

func TestDemoProvisionSkipsProductWithoutStock(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	if _, err := pool.Exec(ctx, `UPDATE key_stock SET state = 'sold' WHERE offer_id IN (
		SELECT o._id FROM offers o JOIN products p ON p._id = o.product_id WHERE p.slug = $1)`, account.DemoSampleSlugs[0]); err != nil {
		t.Fatal(err)
	}
	addDemoUser(t, pool, "demo1", time.Hour)
	if err := account.NewDemoUsers(pool, time.Now).Provision(ctx, "demo1"); err != nil {
		t.Fatal(err)
	}
	if n := count(t, pool, "SELECT count(*) FROM orders WHERE user_id = 'demo1'"); n != len(account.DemoSampleSlugs)-1 {
		t.Fatalf("sample orders = %d, want %d", n, len(account.DemoSampleSlugs)-1)
	}
}
