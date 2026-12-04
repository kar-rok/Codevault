package authstore

import (
	"context"
	"errors"
	"log"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

// SweepInterval is how often expired sessions and verifications are deleted.
const SweepInterval = time.Hour

// Sweep deletes expired sessions and verifications once now and then every
// interval until ctx is cancelled. Lookups already ignore expired rows; this
// only keeps the tables from growing.
func (s *Store) Sweep(ctx context.Context, interval time.Duration) {
	s.SweepOnce(ctx)
	t := time.NewTicker(interval)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			s.SweepOnce(ctx)
		}
	}
}

// SweepOnce deletes expired sessions and verifications and logs the counts.
func (s *Store) SweepOnce(ctx context.Context) {
	sessions, err := s.q.DeleteExpiredSessions(ctx)
	if err != nil {
		logSweepError(ctx, "sessions", err)
	}
	verifications, verr := s.q.DeleteExpiredVerifications(ctx)
	if verr != nil {
		logSweepError(ctx, "verifications", verr)
	}
	if err == nil && verr == nil && sessions+verifications > 0 {
		log.Printf("authstore: swept %d expired sessions, %d expired verifications", sessions, verifications)
	}
}

// logSweepError logs only the SQLSTATE: raw errors can echo stored values.
func logSweepError(ctx context.Context, table string, err error) {
	if ctx.Err() != nil {
		return
	}
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		log.Printf("authstore: sweep %s failed SQLSTATE %s", table, pg.Code)
		return
	}
	log.Printf("authstore: sweep %s failed (%T)", table, err)
}
