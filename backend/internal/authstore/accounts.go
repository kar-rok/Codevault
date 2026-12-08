package authstore

import (
	"context"

	authv1 "github.com/Trol/Codevault/backend/gen/codevault/auth/v1"
	"github.com/Trol/Codevault/backend/internal/db"
)

func (s *Service) FindAccountsByProvider(ctx context.Context, req *authv1.FindAccountsByProviderRequest) (*authv1.FindAccountsByProviderResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	rows, err := s.store.q.FindAccountsByProvider(ctx, db.FindAccountsByProviderParams{
		ProviderID: req.GetProviderId(), AccountID: req.GetAccountId(),
	})
	if err != nil {
		return nil, mapError(err)
	}
	out := make([]*authv1.Account, 0, len(rows))
	for _, r := range rows {
		out = append(out, accountToProto(r))
	}
	return &authv1.FindAccountsByProviderResponse{Accounts: out}, nil
}

func (s *Service) GetAccount(ctx context.Context, req *authv1.GetAccountRequest) (*authv1.GetAccountResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	a, err := s.store.q.GetAccountByID(ctx, req.GetId())
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.GetAccountResponse{Account: accountToProto(a)}, nil
}

func (s *Service) UpdateAccount(ctx context.Context, req *authv1.UpdateAccountRequest) (*authv1.UpdateAccountResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	a, err := s.store.q.UpdateAccount(ctx, db.UpdateAccountParams{
		ID: req.GetId(), AccessToken: optText(req.AccessToken), RefreshToken: optText(req.RefreshToken),
		IDToken: optText(req.IdToken), AccessTokenExpiresAt: ts(req.GetAccessTokenExpiresAt()),
		RefreshTokenExpiresAt: ts(req.GetRefreshTokenExpiresAt()), Scope: optText(req.Scope),
	})
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.UpdateAccountResponse{Account: accountToProto(a)}, nil
}

func (s *Service) DeleteAccount(ctx context.Context, req *authv1.DeleteAccountRequest) (*authv1.DeleteAccountResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	n, err := s.store.q.DeleteAccountByID(ctx, req.GetId())
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.DeleteAccountResponse{Deleted: n}, nil
}
