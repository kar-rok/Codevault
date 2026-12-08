package cart

import (
	"context"
	"log"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	cartv1 "github.com/Trol/Codevault/backend/gen/codevault/cart/v1"
	"github.com/Trol/Codevault/backend/internal/session"
)

// Service implements cartv1.CartServiceServer for the session user.
type Service struct {
	cartv1.UnimplementedCartServiceServer
	store *Store
}

func NewService(store *Store) *Service { return &Service{store: store} }

var errUnauthenticated = status.Error(codes.Unauthenticated, "unauthenticated")

func (s *Service) GetCart(ctx context.Context, _ *cartv1.GetCartRequest) (*cartv1.GetCartResponse, error) {
	userID, ok := session.UserFrom(ctx)
	if !ok {
		return nil, errUnauthenticated
	}
	lines, err := s.store.Get(ctx, userID)
	if err != nil {
		return nil, internal(err)
	}
	return &cartv1.GetCartResponse{Lines: linesToProto(lines)}, nil
}

func (s *Service) SetCart(ctx context.Context, req *cartv1.SetCartRequest) (*cartv1.SetCartResponse, error) {
	userID, ok := session.UserFrom(ctx)
	if !ok {
		return nil, errUnauthenticated
	}
	lines, err := s.store.Set(ctx, userID, linesFromProto(req.GetLines()))
	if err != nil {
		return nil, internal(err)
	}
	return &cartv1.SetCartResponse{Lines: linesToProto(lines)}, nil
}

// internal logs the cause server-side and answers without details.
func internal(err error) error {
	log.Printf("cart: %v", err)
	return status.Error(codes.Internal, "internal error")
}

func linesFromProto(in []*cartv1.CartLine) []Line {
	out := make([]Line, 0, len(in))
	for _, l := range in {
		out = append(out, Line{Slug: l.GetProductSlug(), Vendor: l.GetVendor(), Qty: l.GetQty()})
	}
	return out
}

func linesToProto(in []Line) []*cartv1.CartLine {
	out := make([]*cartv1.CartLine, 0, len(in))
	for _, l := range in {
		out = append(out, &cartv1.CartLine{ProductSlug: l.Slug, Vendor: l.Vendor, Qty: l.Qty})
	}
	return out
}
