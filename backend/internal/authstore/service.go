package authstore

import (
	"context"

	authv1 "github.com/Trol/Codevault/backend/gen/codevault/auth/v1"
	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/session"
)

// Service implements authv1.AuthStoreServiceServer over a Store.
type Service struct {
	authv1.UnimplementedAuthStoreServiceServer
	store   *Store
	limiter EmailLimiter
	demo    DemoUsers
}

// EmailLimiter counts a magic-link request and reports whether it is allowed.
// ip is empty when unknown.
type EmailLimiter interface {
	Allow(ctx context.Context, email, ip string) bool
}

// NewService returns an auth store service. A nil limiter denies every
// CheckEmailRateLimit call (fail-closed).
func NewService(store *Store, limiter EmailLimiter) *Service {
	return &Service{store: store, limiter: limiter}
}

func (s *Service) CheckEmailRateLimit(ctx context.Context, req *authv1.CheckEmailRateLimitRequest) (*authv1.CheckEmailRateLimitResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	if s.limiter == nil {
		return &authv1.CheckEmailRateLimitResponse{}, nil
	}
	ip, _ := session.ClientIPFrom(ctx)
	return &authv1.CheckEmailRateLimitResponse{Allowed: s.limiter.Allow(ctx, req.GetEmail(), ip)}, nil
}

func (s *Service) CreateUser(ctx context.Context, req *authv1.CreateUserRequest) (*authv1.CreateUserResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	u, err := s.store.q.CreateUser(ctx, db.CreateUserParams{
		ID: req.GetId(), Name: req.GetName(), Email: normEmail(req.GetEmail()),
		EmailVerified: req.GetEmailVerified(), Image: text(req.GetImage()), DemoExpiresAt: ts(req.GetDemoExpiresAt()),
	})
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.CreateUserResponse{User: userToProto(u)}, nil
}

func (s *Service) GetUser(ctx context.Context, req *authv1.GetUserRequest) (*authv1.GetUserResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	var (
		u   db.User
		err error
	)
	switch k := req.GetKey().(type) {
	case *authv1.GetUserRequest_Id:
		u, err = s.store.q.GetUserByID(ctx, k.Id)
	case *authv1.GetUserRequest_Email:
		u, err = s.store.q.GetUserByEmail(ctx, normEmail(k.Email))
	default:
		return nil, errBadKey
	}
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.GetUserResponse{User: userToProto(u)}, nil
}

func (s *Service) UpdateUser(ctx context.Context, req *authv1.UpdateUserRequest) (*authv1.UpdateUserResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	p := db.UpdateUserParams{ID: req.GetId(), Name: optText(req.Name), Image: optText(req.Image)}
	if req.Email != nil {
		p.Email = text(normEmail(req.GetEmail()))
	}
	if req.EmailVerified != nil {
		p.EmailVerified.Bool, p.EmailVerified.Valid = req.GetEmailVerified(), true
	}
	if req.TwoFactorEnabled != nil {
		p.TwoFactorEnabled.Bool, p.TwoFactorEnabled.Valid = req.GetTwoFactorEnabled(), true
	}
	u, err := s.store.q.UpdateUser(ctx, p)
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.UpdateUserResponse{User: userToProto(u)}, nil
}

func (s *Service) CreateSession(ctx context.Context, req *authv1.CreateSessionRequest) (*authv1.CreateSessionResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	sess, err := s.store.q.CreateSession(ctx, db.CreateSessionParams{
		ID: req.GetId(), UserID: req.GetUserId(), Token: HashToken(req.GetToken()),
		ExpiresAt: ts(req.GetExpiresAt()), IpAddress: text(req.GetIpAddress()), UserAgent: text(req.GetUserAgent()),
	})
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.CreateSessionResponse{Session: sessionToProto(sess)}, nil
}

func (s *Service) GetSessionByToken(ctx context.Context, req *authv1.GetSessionByTokenRequest) (*authv1.GetSessionByTokenResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	sess, err := s.store.q.GetSessionByTokenHash(ctx, HashToken(req.GetToken()))
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.GetSessionByTokenResponse{Session: sessionToProto(sess)}, nil
}

func (s *Service) ListSessions(ctx context.Context, req *authv1.ListSessionsRequest) (*authv1.ListSessionsResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	rows, err := s.store.q.ListSessionsByUser(ctx, req.GetUserId())
	if err != nil {
		return nil, mapError(err)
	}
	out := make([]*authv1.Session, 0, len(rows))
	for _, r := range rows {
		out = append(out, sessionToProto(r))
	}
	return &authv1.ListSessionsResponse{Sessions: out}, nil
}

func (s *Service) UpdateSession(ctx context.Context, req *authv1.UpdateSessionRequest) (*authv1.UpdateSessionResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	sess, err := s.store.q.UpdateSession(ctx, db.UpdateSessionParams{
		TokenHash: HashToken(req.GetToken()), ExpiresAt: ts(req.GetExpiresAt()),
		IpAddress: optText(req.IpAddress), UserAgent: optText(req.UserAgent),
	})
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.UpdateSessionResponse{Session: sessionToProto(sess)}, nil
}

func (s *Service) DeleteSession(ctx context.Context, req *authv1.DeleteSessionRequest) (*authv1.DeleteSessionResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	var (
		n   int64
		err error
	)
	switch k := req.GetKey().(type) {
	case *authv1.DeleteSessionRequest_Id:
		n, err = s.store.q.DeleteSessionByID(ctx, k.Id)
	case *authv1.DeleteSessionRequest_Token:
		n, err = s.store.q.DeleteSessionByTokenHash(ctx, HashToken(k.Token))
	default:
		return nil, errBadKey
	}
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.DeleteSessionResponse{Deleted: n}, nil
}

func (s *Service) DeleteUserSessions(ctx context.Context, req *authv1.DeleteUserSessionsRequest) (*authv1.DeleteUserSessionsResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	n, err := s.store.q.DeleteSessionsByUser(ctx, req.GetUserId())
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.DeleteUserSessionsResponse{Deleted: n}, nil
}

func (s *Service) CreateVerification(ctx context.Context, req *authv1.CreateVerificationRequest) (*authv1.CreateVerificationResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	v, err := s.store.q.CreateVerification(ctx, db.CreateVerificationParams{
		ID: req.GetId(), Identifier: req.GetIdentifier(), Value: req.GetValue(), ExpiresAt: ts(req.GetExpiresAt()),
	})
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.CreateVerificationResponse{Verification: verificationToProto(v)}, nil
}

func (s *Service) GetVerification(ctx context.Context, req *authv1.GetVerificationRequest) (*authv1.GetVerificationResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	v, err := s.store.q.GetVerificationByIdentifier(ctx, req.GetIdentifier())
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.GetVerificationResponse{Verification: verificationToProto(v)}, nil
}

func (s *Service) DeleteVerification(ctx context.Context, req *authv1.DeleteVerificationRequest) (*authv1.DeleteVerificationResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	var (
		n   int64
		err error
	)
	switch k := req.GetKey().(type) {
	case *authv1.DeleteVerificationRequest_Id:
		n, err = s.store.q.DeleteVerificationByID(ctx, k.Id)
	case *authv1.DeleteVerificationRequest_Identifier:
		n, err = s.store.q.DeleteVerificationByIdentifier(ctx, k.Identifier)
	default:
		return nil, errBadKey
	}
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.DeleteVerificationResponse{Deleted: n}, nil
}

func (s *Service) CreateAccount(ctx context.Context, req *authv1.CreateAccountRequest) (*authv1.CreateAccountResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	a, err := s.store.q.CreateAccount(ctx, db.CreateAccountParams{
		ID: req.GetId(), UserID: req.GetUserId(), AccountID: req.GetAccountId(), ProviderID: req.GetProviderId(),
		AccessToken: text(req.GetAccessToken()), RefreshToken: text(req.GetRefreshToken()), IDToken: text(req.GetIdToken()),
		AccessTokenExpiresAt: ts(req.GetAccessTokenExpiresAt()), RefreshTokenExpiresAt: ts(req.GetRefreshTokenExpiresAt()),
		Scope: text(req.GetScope()), Password: text(req.GetPassword()),
	})
	if err != nil {
		return nil, mapError(err)
	}
	return &authv1.CreateAccountResponse{Account: accountToProto(a)}, nil
}

func (s *Service) ListAccounts(ctx context.Context, req *authv1.ListAccountsRequest) (*authv1.ListAccountsResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	rows, err := s.store.q.ListAccountsByUser(ctx, req.GetUserId())
	if err != nil {
		return nil, mapError(err)
	}
	out := make([]*authv1.Account, 0, len(rows))
	for _, r := range rows {
		out = append(out, accountToProto(r))
	}
	return &authv1.ListAccountsResponse{Accounts: out}, nil
}

func userToProto(u db.User) *authv1.User {
	return &authv1.User{
		Id: u.ID, Name: u.Name, Email: u.Email, EmailVerified: u.EmailVerified, Image: u.Image.String,
		CreatedAt: toTS(u.CreatedAt), UpdatedAt: toTS(u.UpdatedAt),
		TwoFactorEnabled: u.TwoFactorEnabled, DemoExpiresAt: toTS(u.DemoExpiresAt),
	}
}

// sessionToProto carries the stored hash as token, never the raw token.
func sessionToProto(s db.Session) *authv1.Session {
	return &authv1.Session{
		Id: s.ID, UserId: s.UserID, Token: s.Token, ExpiresAt: toTS(s.ExpiresAt),
		IpAddress: s.IpAddress.String, UserAgent: s.UserAgent.String,
		CreatedAt: toTS(s.CreatedAt), UpdatedAt: toTS(s.UpdatedAt),
	}
}

func verificationToProto(v db.Verification) *authv1.Verification {
	return &authv1.Verification{
		Id: v.ID, Identifier: v.Identifier, Value: v.Value, ExpiresAt: toTS(v.ExpiresAt),
		CreatedAt: toTS(v.CreatedAt), UpdatedAt: toTS(v.UpdatedAt),
	}
}

func accountToProto(a db.Account) *authv1.Account {
	return &authv1.Account{
		Id: a.ID, UserId: a.UserID, AccountId: a.AccountID, ProviderId: a.ProviderID,
		AccessToken: a.AccessToken.String, RefreshToken: a.RefreshToken.String, IdToken: a.IDToken.String,
		AccessTokenExpiresAt: toTS(a.AccessTokenExpiresAt), RefreshTokenExpiresAt: toTS(a.RefreshTokenExpiresAt),
		Scope: a.Scope.String, Password: a.Password.String,
		CreatedAt: toTS(a.CreatedAt), UpdatedAt: toTS(a.UpdatedAt),
	}
}
