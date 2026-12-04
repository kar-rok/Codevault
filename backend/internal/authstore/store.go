// Package authstore stores Better Auth users, sessions, verifications and
// accounts behind fixed queries, one RPC per adapter operation.
package authstore

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"log"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/Trol/Codevault/backend/internal/clientauth"
	"github.com/Trol/Codevault/backend/internal/db"
)

// Store wraps the generated auth queries.
type Store struct{ q *db.Queries }

// NewStore returns a store over q.
func NewStore(q *db.Queries) *Store { return &Store{q: q} }

// HashToken is the stored form of a raw session token.
func HashToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

// normEmail makes lookups case-insensitive; emails are stored lowercase.
func normEmail(e string) string { return strings.ToLower(e) }

// authorize allows only frontend clients; without auth (dev) there is no client.
func authorize(ctx context.Context) error {
	if c, ok := clientauth.ClientFrom(ctx); ok && c.Role != clientauth.RoleFrontend {
		return status.Error(codes.PermissionDenied, "permission denied")
	}
	return nil
}

// errBadKey answers a oneof key the validator should already have required.
var errBadKey = status.Error(codes.InvalidArgument, "invalid argument")

// mapError turns database errors into status codes with fixed messages. Only
// the SQLSTATE is logged: raw errors can echo stored values such as tokens.
func mapError(err error) error {
	var pg *pgconn.PgError
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return status.Error(codes.NotFound, "not found")
	case errors.As(err, &pg) && pg.Code == "23505":
		return status.Error(codes.AlreadyExists, "already exists")
	case errors.As(err, &pg) && pg.Code == "23503":
		return status.Error(codes.NotFound, "not found")
	}
	if errors.As(err, &pg) {
		log.Printf("authstore: database error SQLSTATE %s", pg.Code)
	} else {
		log.Printf("authstore: database error (%T)", err)
	}
	return status.Error(codes.Internal, "internal error")
}

func text(s string) pgtype.Text { return pgtype.Text{String: s, Valid: s != ""} }

func optText(s *string) pgtype.Text {
	if s == nil {
		return pgtype.Text{}
	}
	return pgtype.Text{String: *s, Valid: true}
}

func ts(t *timestamppb.Timestamp) pgtype.Timestamptz {
	if t == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: t.AsTime(), Valid: true}
}

func toTS(t pgtype.Timestamptz) *timestamppb.Timestamp {
	if !t.Valid {
		return nil
	}
	return timestamppb.New(t.Time.In(time.UTC))
}

// LookupSession resolves a raw session token to its user. Expired or unknown
// tokens report ok=false with a nil error; any other failure returns err.
func (s *Store) LookupSession(ctx context.Context, raw string) (string, bool, error) {
	sess, err := s.q.GetSessionByTokenHash(ctx, HashToken(raw))
	if errors.Is(err, pgx.ErrNoRows) {
		return "", false, nil
	}
	if err != nil {
		return "", false, err
	}
	return sess.UserID, true, nil
}
