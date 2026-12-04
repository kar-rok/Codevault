package orders

import (
	"context"
	"errors"
	"log"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/types/known/timestamppb"

	ordersv1 "github.com/Trol/Codevault/backend/gen/codevault/orders/v1"
	"github.com/Trol/Codevault/backend/internal/session"
)

// Service implements ordersv1.OrdersServiceServer over a Store.
type Service struct {
	ordersv1.UnimplementedOrdersServiceServer
	store  *Store
	prices PriceFunc
}

// NewService returns an orders service that prices lines with prices.
func NewService(store *Store, prices PriceFunc) *Service {
	return &Service{store: store, prices: prices}
}

func (s *Service) HoldCart(ctx context.Context, req *ordersv1.HoldCartRequest) (*ordersv1.HoldCartResponse, error) {
	id, short, err := s.store.Hold(ctx, req.GetHoldId(), linesFromProto(req.GetLines()))
	if err != nil {
		return nil, mapError(err)
	}
	return &ordersv1.HoldCartResponse{HoldId: id, Shortfalls: shortfallsToProto(short)}, nil
}

func (s *Service) ReleaseHold(ctx context.Context, req *ordersv1.ReleaseHoldRequest) (*ordersv1.ReleaseHoldResponse, error) {
	if err := s.store.ReleaseHold(ctx, req.GetHoldId()); err != nil {
		return nil, mapError(err)
	}
	return &ordersv1.ReleaseHoldResponse{}, nil
}

func (s *Service) CreateOrder(ctx context.Context, req *ordersv1.CreateOrderRequest) (*ordersv1.CreateOrderResponse, error) {
	userID, _ := session.UserFrom(ctx)
	created, err := s.store.CreateOrder(ctx, NewOrder{
		HoldID: req.GetHoldId(),
		Lines:  linesFromProto(req.GetLines()),
		Method: Method(req.GetMethod()),
		Email:  req.GetEmail(),
		UserID: userID,
	}, s.prices)
	if err != nil {
		return nil, mapError(err)
	}
	return &ordersv1.CreateOrderResponse{
		OrderId:     created.OrderID,
		AccessToken: created.AccessToken,
		Shortfalls:  shortfallsToProto(created.Short),
	}, nil
}

func (s *Service) SettleOrder(ctx context.Context, req *ordersv1.SettleOrderRequest) (*ordersv1.SettleOrderResponse, error) {
	if err := s.store.Settle(ctx, req.GetOrderId(), req.GetApprove(), req.GetKeepHold()); err != nil {
		return nil, mapError(err)
	}
	return &ordersv1.SettleOrderResponse{}, nil
}

func (s *Service) GetOrder(ctx context.Context, req *ordersv1.GetOrderRequest) (*ordersv1.GetOrderResponse, error) {
	view, err := s.store.GetOrder(ctx, req.GetOrderId(), ownerFromProto(ctx, req.GetOwner()))
	if err != nil {
		return nil, mapError(err)
	}
	return &ordersv1.GetOrderResponse{Order: orderToProto(view)}, nil
}

func (s *Service) GetOrderByToken(ctx context.Context, req *ordersv1.GetOrderByTokenRequest) (*ordersv1.GetOrderByTokenResponse, error) {
	view, err := s.store.OrderByToken(ctx, req.GetToken())
	if err != nil {
		return nil, mapError(err)
	}
	return &ordersv1.GetOrderByTokenResponse{Order: orderToProto(view)}, nil
}

func (s *Service) ListOrders(ctx context.Context, req *ordersv1.ListOrdersRequest) (*ordersv1.ListOrdersResponse, error) {
	userID, ok := session.UserFrom(ctx)
	if !ok {
		return nil, errUnauthenticated
	}
	views, err := s.store.ListOrders(ctx, userID)
	if err != nil {
		return nil, mapError(err)
	}
	out := make([]*ordersv1.Order, 0, len(views))
	for _, v := range views {
		out = append(out, orderToProto(v))
	}
	return &ordersv1.ListOrdersResponse{Orders: out}, nil
}

func (s *Service) ListKeys(ctx context.Context, req *ordersv1.ListKeysRequest) (*ordersv1.ListKeysResponse, error) {
	userID, ok := session.UserFrom(ctx)
	if !ok {
		return nil, errUnauthenticated
	}
	keys, err := s.store.ListKeys(ctx, userID)
	if err != nil {
		return nil, mapError(err)
	}
	return &ordersv1.ListKeysResponse{Keys: keysToProto(keys)}, nil
}

func (s *Service) RevealKey(ctx context.Context, req *ordersv1.RevealKeyRequest) (*ordersv1.RevealKeyResponse, error) {
	key, err := s.store.RevealKey(ctx, req.GetKeyId(), ownerFromProto(ctx, req.GetOwner()))
	if err != nil {
		return nil, mapError(err)
	}
	return &ordersv1.RevealKeyResponse{Key: keyToProto(key)}, nil
}

func (s *Service) ReturnKey(ctx context.Context, req *ordersv1.ReturnKeyRequest) (*ordersv1.ReturnKeyResponse, error) {
	key, err := s.store.ReturnKey(ctx, req.GetKeyId(), ownerFromProto(ctx, req.GetOwner()))
	if err != nil {
		return nil, mapError(err)
	}
	return &ordersv1.ReturnKeyResponse{Key: keyToProto(key)}, nil
}

var errUnauthenticated = status.Error(codes.Unauthenticated, "unauthenticated")

// mapError turns domain errors into status codes with fixed messages; the
// full error is logged server-side so no internal detail reaches clients.
func mapError(err error) error {
	log.Printf("orders: %v", err)
	switch {
	case errors.Is(err, ErrNotFound):
		return status.Error(codes.NotFound, "not found")
	case errors.Is(err, ErrConflict):
		return status.Error(codes.FailedPrecondition, "conflict")
	case errors.Is(err, ErrInvalid):
		return status.Error(codes.InvalidArgument, "invalid argument")
	}
	return status.Error(codes.Internal, "internal error")
}

func linesFromProto(in []*ordersv1.CartLine) []Line {
	lines := make([]Line, 0, len(in))
	for _, l := range in {
		lines = append(lines, Line{Slug: l.GetSlug(), Vendor: l.GetVendor(), Qty: l.GetQty()})
	}
	return lines
}

func shortfallsToProto(in []Shortfall) []*ordersv1.Shortfall {
	out := make([]*ordersv1.Shortfall, 0, len(in))
	for _, s := range in {
		out = append(out, &ordersv1.Shortfall{Slug: s.Slug, Vendor: s.Vendor, Available: s.Available})
	}
	return out
}

// ownerFromProto adds the session user, which only the interceptor may set.
func ownerFromProto(ctx context.Context, o *ordersv1.Owner) Owner {
	userID, _ := session.UserFrom(ctx)
	return Owner{UserID: userID, OrderID: o.GetOrderId(), Token: o.GetToken()}
}

func orderToProto(v OrderView) *ordersv1.Order {
	items := make([]*ordersv1.OrderItem, 0, len(v.Items))
	for _, it := range v.Items {
		items = append(items, &ordersv1.OrderItem{
			ProductSlug: it.ProductSlug, ProductName: it.ProductName, Vendor: it.Vendor,
			Qty: it.Qty, UnitCents: it.UnitCents,
		})
	}
	return &ordersv1.Order{
		Id: v.ID, Status: v.Status, Method: v.Method, Email: v.Email,
		SubtotalCents: v.Subtotal, FeeCents: v.Fee, TotalCents: v.Total,
		CreatedAt: timestamppb.New(v.CreatedAt), Items: items, Keys: keysToProto(v.Keys),
	}
}

func keysToProto(in []KeyView) []*ordersv1.Key {
	out := make([]*ordersv1.Key, 0, len(in))
	for _, k := range in {
		out = append(out, keyToProto(k))
	}
	return out
}

func keyToProto(k KeyView) *ordersv1.Key {
	return &ordersv1.Key{
		Id: k.ID, ProductSlug: k.ProductSlug, ProductName: k.ProductName, Vendor: k.Vendor,
		UnitCents: k.UnitCents, State: k.State, Code: k.Code,
		RevealedAt: optionalTimestamp(k.RevealedAt), RefundedAt: optionalTimestamp(k.RefundedAt),
	}
}

func optionalTimestamp(t *time.Time) *timestamppb.Timestamp {
	if t == nil {
		return nil
	}
	return timestamppb.New(*t)
}
