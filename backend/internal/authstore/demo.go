package authstore

import (
	"context"
	"log"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	authv1 "github.com/Trol/Codevault/backend/gen/codevault/auth/v1"
)

// DemoUsers provisions and deletes the temporary users behind demo sign-ins.
type DemoUsers interface {
	Provision(ctx context.Context, userID string) error
	Delete(ctx context.Context, userID string) (int64, error)
}

// WithDemoUsers enables the demo user RPCs; without it they are UNIMPLEMENTED.
func (s *Service) WithDemoUsers(d DemoUsers) *Service {
	s.demo = d
	return s
}

var errNoDemo = status.Error(codes.Unimplemented, "demo users are not enabled")

func (s *Service) ProvisionDemoUser(ctx context.Context, req *authv1.ProvisionDemoUserRequest) (*authv1.ProvisionDemoUserResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	if s.demo == nil {
		return nil, errNoDemo
	}
	if err := s.demo.Provision(ctx, req.GetUserId()); err != nil {
		log.Printf("authstore: provision demo user: %v", err)
		return nil, status.Error(codes.Internal, "internal error")
	}
	return &authv1.ProvisionDemoUserResponse{}, nil
}

func (s *Service) DeleteDemoUser(ctx context.Context, req *authv1.DeleteDemoUserRequest) (*authv1.DeleteDemoUserResponse, error) {
	if err := authorize(ctx); err != nil {
		return nil, err
	}
	if s.demo == nil {
		return nil, errNoDemo
	}
	n, err := s.demo.Delete(ctx, req.GetUserId())
	if err != nil {
		log.Printf("authstore: delete demo user: %v", err)
		return nil, status.Error(codes.Internal, "internal error")
	}
	return &authv1.DeleteDemoUserResponse{Deleted: n}, nil
}
