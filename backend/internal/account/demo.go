// Package account manages the temporary users behind demo sign-ins: their
// starting data, and their deletion on sign-out or expiry.
package account

import (
	"context"
	"errors"
	"fmt"
	"log"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/orders"
	"github.com/Trol/Codevault/backend/internal/support"
	"github.com/Trol/Codevault/backend/internal/wallet"
)

const (
	// DemoStartingCreditCents is the wallet credit every demo user starts with.
	DemoStartingCreditCents = 2000
	// CleanupInterval is how often expired demo users are deleted.
	CleanupInterval = 15 * time.Minute
	// sweepBatch caps the users one sweep query returns; sweeps loop until done.
	sweepBatch = 100
)

// ReleaseFunc returns a user's keys to stock inside tx, before the user row goes.
type ReleaseFunc func(ctx context.Context, tx pgx.Tx, userID string) error

// DemoUsers provisions and deletes demo users.
type DemoUsers struct {
	pool *pgxpool.Pool
	now  func() time.Time
}

// NewDemoUsers returns demo user management over pool.
func NewDemoUsers(pool *pgxpool.Pool, now func() time.Time) *DemoUsers {
	return &DemoUsers{pool: pool, now: now}
}

// Provision gives a fresh demo user its starting credit, welcome ticket and
// sample orders.
// It does nothing for a real user or a demo user that already has wallet rows.
func (d *DemoUsers) Provision(ctx context.Context, userID string) error {
	return pgx.BeginFunc(ctx, d.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		if err := q.LockUserOrders(ctx, pgtype.Text{String: userID, Valid: true}); err != nil {
			return err
		}
		user, err := q.LockDemoUser(ctx, userID)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if n, err := q.CountWalletTransactions(ctx, userID); err != nil || n > 0 {
			return err
		}
		if err := wallet.Credit(ctx, tx, userID, wallet.KindRedeem, DemoStartingCreditCents, ""); err != nil {
			return err
		}
		if err := support.CreateWelcomeTicket(ctx, tx, userID, d.now()); err != nil {
			return err
		}
		return provisionSamples(ctx, tx, userID, user.Email)
	})
}

// Delete releases a demo user's keys and deletes the user; the cascades
// remove its sessions, wallet, tickets and two-factor rows. It reports 0 for
// a real or unknown user.
func (d *DemoUsers) Delete(ctx context.Context, userID string) (int64, error) {
	return deleteDemoUser(ctx, d.pool, userID, orders.ReleaseUserKeys)
}

func deleteDemoUser(ctx context.Context, pool *pgxpool.Pool, userID string, release ReleaseFunc) (int64, error) {
	var deleted int64
	err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		if err := q.LockUserOrders(ctx, pgtype.Text{String: userID, Valid: true}); err != nil {
			return err
		}
		if _, err := q.LockDemoUser(ctx, userID); errors.Is(err, pgx.ErrNoRows) {
			return nil
		} else if err != nil {
			return err
		}
		if err := release(ctx, tx, userID); err != nil {
			return fmt.Errorf("release keys: %w", err)
		}
		n, err := q.DeleteDemoUser(ctx, userID)
		deleted = n
		return err
	})
	return deleted, err
}

// SweepExpired deletes every demo user whose expiry has passed and reports
// how many went. It stops at the first failure, leaving that user in place.
func SweepExpired(ctx context.Context, pool *pgxpool.Pool, release ReleaseFunc) (int, error) {
	total := 0
	for {
		ids, err := db.New(pool).ListExpiredDemoUsers(ctx, sweepBatch)
		if err != nil {
			return total, err
		}
		for _, id := range ids {
			n, err := deleteDemoUser(ctx, pool, id, release)
			if err != nil {
				return total, err
			}
			total += int(n)
		}
		if len(ids) < sweepBatch {
			return total, nil
		}
	}
}

// StartCleanup sweeps expired demo users every interval until ctx ends.
func StartCleanup(ctx context.Context, pool *pgxpool.Pool, every time.Duration) {
	go func() {
		ticker := time.NewTicker(every)
		defer ticker.Stop()
		for {
			if n, err := SweepExpired(ctx, pool, orders.ReleaseUserKeys); err != nil {
				log.Printf("account: demo cleanup: %v", err)
			} else if n > 0 {
				log.Printf("account: deleted %d expired demo users", n)
			}
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}
		}
	}()
}
