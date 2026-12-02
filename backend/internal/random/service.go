package random

import (
	"context"

	randomv1 "github.com/Trol/Codevault/backend/gen/codevault/random/v1"
)

// Service implements randomv1.RandomNumberServiceServer.
type Service struct {
	randomv1.UnimplementedRandomNumberServiceServer
	generate Generator
}

var _ randomv1.RandomNumberServiceServer = (*Service)(nil)

// NewService returns a Service that draws numbers from gen.
func NewService(gen Generator) *Service {
	return &Service{generate: gen}
}

// GetRandomNumber returns a number in the requested inclusive range.
func (s *Service) GetRandomNumber(_ context.Context, req *randomv1.GetRandomNumberRequest) (*randomv1.GetRandomNumberResponse, error) {
	return &randomv1.GetRandomNumberResponse{Value: s.generate(req.GetMin(), req.GetMax())}, nil
}
