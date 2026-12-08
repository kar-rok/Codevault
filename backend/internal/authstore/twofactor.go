package authstore

import (
	"context"

	"github.com/jackc/pgx/v5/pgtype"

	authv1 "github.com/Trol/Codevault/backend/gen/codevault/auth/v1"
	"github.com/Trol/Codevault/backend/internal/db"
)

func (s *Service) CreateTwoFactor(ctx context.Context, req *authv1.CreateTwoFactorRequest) (*authv1.CreateTwoFactorResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	tf, err := s.store.q.CreateTwoFactor(ctx, db.CreateTwoFactorParams{
		ID: req.GetId(), UserID: req.GetUserId(), Secret: req.GetSecret(),
		BackupCodes: req.GetBackupCodes(), Verified: req.GetVerified(),
	})
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.CreateTwoFactorResponse{TwoFactor: twoFactorToProto(tf)}, nil
}

func (s *Service) GetTwoFactorByUser(ctx context.Context, req *authv1.GetTwoFactorByUserRequest) (*authv1.GetTwoFactorByUserResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	tf, err := s.store.q.GetTwoFactorByUser(ctx, req.GetUserId())
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.GetTwoFactorByUserResponse{TwoFactor: twoFactorToProto(tf)}, nil
}

func (s *Service) GetTwoFactor(ctx context.Context, req *authv1.GetTwoFactorRequest) (*authv1.GetTwoFactorResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	g := guardParams(req.GetGuard())
	tf, err := s.store.q.GetTwoFactor(ctx, db.GetTwoFactorParams{
		ID: req.GetId(), GuardBackupCodes: g.backupCodes, GuardMinFailed: g.minFailed,
		GuardLockedUntilNotAfter: g.lockedUntilNotAfter,
	})
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.GetTwoFactorResponse{TwoFactor: twoFactorToProto(tf)}, nil
}

func (s *Service) UpdateTwoFactor(ctx context.Context, req *authv1.UpdateTwoFactorRequest) (*authv1.UpdateTwoFactorResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	g := guardParams(req.GetGuard())
	p := db.UpdateTwoFactorParams{
		ID: req.GetId(), Secret: optText(req.Secret), BackupCodes: optText(req.BackupCodes),
		FailedIncrement: req.GetFailedVerificationIncrement(), ClearLockedUntil: req.GetClearLockedUntil(),
		LockedUntil: ts(req.GetLockedUntil()), GuardBackupCodes: g.backupCodes, GuardMinFailed: g.minFailed,
		GuardLockedUntilNotAfter: g.lockedUntilNotAfter,
	}
	if req.Verified != nil {
		p.Verified = pgtype.Bool{Bool: req.GetVerified(), Valid: true}
	}
	if req.FailedVerificationCount != nil {
		p.FailedVerificationCount = pgtype.Int4{Int32: req.GetFailedVerificationCount(), Valid: true}
	}
	tf, err := s.store.q.UpdateTwoFactor(ctx, p)
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.UpdateTwoFactorResponse{TwoFactor: twoFactorToProto(tf)}, nil
}

func (s *Service) DeleteTwoFactor(ctx context.Context, req *authv1.DeleteTwoFactorRequest) (*authv1.DeleteTwoFactorResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	n, err := s.store.q.DeleteTwoFactorsByUser(ctx, req.GetUserId())
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.DeleteTwoFactorResponse{Deleted: n}, nil
}

type twoFactorGuard struct {
	backupCodes         pgtype.Text
	minFailed           pgtype.Int4
	lockedUntilNotAfter pgtype.Timestamptz
}

func guardParams(g *authv1.TwoFactorGuard) twoFactorGuard {
	if g == nil {
		return twoFactorGuard{}
	}
	out := twoFactorGuard{
		backupCodes:         optText(g.BackupCodes),
		lockedUntilNotAfter: ts(g.GetLockedUntilNotAfter()),
	}
	if g.MinFailedVerificationCount != nil {
		out.minFailed = pgtype.Int4{Int32: g.GetMinFailedVerificationCount(), Valid: true}
	}
	return out
}

func twoFactorToProto(tf db.TwoFactor) *authv1.TwoFactor {
	return &authv1.TwoFactor{
		Id: tf.ID, UserId: tf.UserID, Secret: tf.Secret, BackupCodes: tf.BackupCodes, Verified: tf.Verified,
		FailedVerificationCount: tf.FailedVerificationCount, LockedUntil: toTS(tf.LockedUntil),
	}
}
