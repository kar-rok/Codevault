package support

import (
	"context"
	"errors"
	"log"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/types/known/timestamppb"

	supportv1 "github.com/Trol/Codevault/backend/gen/codevault/support/v1"
	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/publicid"
	"github.com/Trol/Codevault/backend/internal/session"
)

// WriteLimitPrefix, WriteLimit and WriteWindow: 10 ticket writes (create,
// reply, close) per user per hour, counted in Redis under rl:ticket:<userId>.
const (
	WriteLimitPrefix = "rl:ticket:"
	WriteLimit       = 10
	WriteWindow      = time.Hour
)

// Limiter counts one call for key; an error means the limiter is down.
type Limiter interface {
	Allow(ctx context.Context, key string) (bool, error)
}

// Service implements supportv1.SupportServiceServer.
type Service struct {
	supportv1.UnimplementedSupportServiceServer
	pool    *pgxpool.Pool
	limiter Limiter
	now     func() time.Time
}

// NewService returns a support service. A nil limiter refuses every write.
func NewService(pool *pgxpool.Pool, limiter Limiter, now func() time.Time) *Service {
	return &Service{pool: pool, limiter: limiter, now: now}
}

var (
	errNotFound = status.Error(codes.NotFound, "not found")
	errClosed   = status.Error(codes.FailedPrecondition, "ticket is closed")
	errInternal = status.Error(codes.Internal, "internal error")
)

func internal(op string, err error) error {
	log.Printf("support: %s: %v", op, err)
	return errInternal
}

// mapError keeps the status errors this package returns and hides the rest.
func mapError(op string, err error) error {
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return errNotFound
	case errors.Is(err, errNotFound), errors.Is(err, errClosed):
		return err
	}
	return internal(op, err)
}

func (s *Service) ListTickets(ctx context.Context, _ *supportv1.ListTicketsRequest) (*supportv1.ListTicketsResponse, error) {
	userID, err := session.RequireUser(ctx)
	if err != nil {
		return nil, err
	}
	rows, err := db.New(s.pool).ListTickets(ctx, userID)
	if err != nil {
		return nil, internal("list", err)
	}
	res := &supportv1.ListTicketsResponse{}
	for _, r := range rows {
		res.Tickets = append(res.Tickets, ticketToProto(r))
	}
	return res, nil
}

func (s *Service) GetTicket(ctx context.Context, req *supportv1.GetTicketRequest) (*supportv1.GetTicketResponse, error) {
	userID, err := session.RequireUser(ctx)
	if err != nil {
		return nil, err
	}
	q := db.New(s.pool)
	t, err := q.GetTicket(ctx, db.GetTicketParams{PublicID: req.GetId(), UserID: userID})
	if err != nil {
		return nil, mapError("get", err)
	}
	msgs, err := q.ListTicketMessages(ctx, t.ID)
	if err != nil {
		return nil, internal("messages", err)
	}
	res := &supportv1.GetTicketResponse{Ticket: ticketToProto(t)}
	for _, m := range msgs {
		res.Messages = append(res.Messages, messageToProto(m))
	}
	return res, nil
}

func (s *Service) CreateTicket(ctx context.Context, req *supportv1.CreateTicketRequest) (*supportv1.CreateTicketResponse, error) {
	userID, err := s.writer(ctx)
	if err != nil {
		return nil, err
	}
	now := s.now()
	var created db.SupportTicket
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		t, txErr := q.CreateTicket(ctx, db.CreateTicketParams{
			PublicID: publicid.New("tkt"), UserID: userID, Subject: req.GetSubject(),
			Status: db.TicketStatusOpen, CreatedAt: at(now),
		})
		if txErr != nil {
			return txErr
		}
		if txErr = addExchange(ctx, q, t.ID, req.GetBody(), now); txErr != nil {
			return txErr
		}
		created, txErr = q.GetTicket(ctx, db.GetTicketParams{PublicID: t.PublicID, UserID: userID})
		return txErr
	})
	if err != nil {
		return nil, internal("create", err)
	}
	return &supportv1.CreateTicketResponse{Ticket: ticketToProto(created)}, nil
}

func (s *Service) Reply(ctx context.Context, req *supportv1.ReplyRequest) (*supportv1.ReplyResponse, error) {
	userID, err := s.writer(ctx)
	if err != nil {
		return nil, err
	}
	t, err := s.changeTicket(ctx, userID, req.GetId(), func(q *db.Queries, t db.SupportTicket) error {
		if t.Status == db.TicketStatusClosed {
			return errClosed
		}
		return addExchange(ctx, q, t.ID, req.GetBody(), after(s.now(), t.UpdatedAt.Time))
	})
	if err != nil {
		return nil, mapError("reply", err)
	}
	return &supportv1.ReplyResponse{Ticket: ticketToProto(t)}, nil
}

func (s *Service) CloseTicket(ctx context.Context, req *supportv1.CloseTicketRequest) (*supportv1.CloseTicketResponse, error) {
	userID, err := s.writer(ctx)
	if err != nil {
		return nil, err
	}
	t, err := s.changeTicket(ctx, userID, req.GetId(), func(q *db.Queries, t db.SupportTicket) error {
		if t.Status == db.TicketStatusClosed {
			return nil
		}
		return q.SetTicketStatus(ctx, db.SetTicketStatusParams{
			TicketID: t.ID, Status: db.TicketStatusClosed, UpdatedAt: at(s.now()),
		})
	})
	if err != nil {
		return nil, mapError("close", err)
	}
	return &supportv1.CloseTicketResponse{Ticket: ticketToProto(t)}, nil
}

// changeTicket runs change on the user's ticket under a row lock and returns
// the ticket as it is afterwards.
func (s *Service) changeTicket(ctx context.Context, userID, id string, change func(*db.Queries, db.SupportTicket) error) (db.SupportTicket, error) {
	var out db.SupportTicket
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		key := db.GetTicketParams{PublicID: id, UserID: userID}
		t, err := q.LockTicket(ctx, db.LockTicketParams(key))
		if err != nil {
			return err
		}
		if err := change(q, t); err != nil {
			return err
		}
		out, err = q.GetTicket(ctx, key)
		return err
	})
	return out, err
}

// writer returns the signed-in user once a write fits the rate limit.
func (s *Service) writer(ctx context.Context) (string, error) {
	userID, err := session.RequireUser(ctx)
	if err != nil {
		return "", err
	}
	if s.limiter == nil {
		return "", status.Error(codes.Unavailable, "try again later")
	}
	ok, err := s.limiter.Allow(ctx, userID)
	if err != nil {
		log.Printf("support: write limiter: %v", err)
		return "", status.Error(codes.Unavailable, "try again later")
	}
	if !ok {
		return "", status.Error(codes.ResourceExhausted, "too many ticket writes")
	}
	return userID, nil
}

var statusToProto = map[db.TicketStatus]supportv1.TicketStatus{
	db.TicketStatusOpen:     supportv1.TicketStatus_TICKET_STATUS_OPEN,
	db.TicketStatusAnswered: supportv1.TicketStatus_TICKET_STATUS_ANSWERED,
	db.TicketStatusClosed:   supportv1.TicketStatus_TICKET_STATUS_CLOSED,
}

var authorToProto = map[db.TicketAuthor]supportv1.MessageAuthor{
	db.TicketAuthorUser:    supportv1.MessageAuthor_MESSAGE_AUTHOR_USER,
	db.TicketAuthorSupport: supportv1.MessageAuthor_MESSAGE_AUTHOR_SUPPORT,
}

func ticketToProto(t db.SupportTicket) *supportv1.Ticket {
	return &supportv1.Ticket{
		Id: t.PublicID, Subject: t.Subject, Status: statusToProto[t.Status],
		CreatedAt: timestamppb.New(t.CreatedAt.Time), UpdatedAt: timestamppb.New(t.UpdatedAt.Time),
	}
}

func messageToProto(m db.TicketMessage) *supportv1.Message {
	return &supportv1.Message{
		Author: authorToProto[m.Author], Body: m.Body, CreatedAt: timestamppb.New(m.CreatedAt.Time),
	}
}
