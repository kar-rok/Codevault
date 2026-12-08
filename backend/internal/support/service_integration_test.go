//go:build integration

package support_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	supportv1 "github.com/Trol/Codevault/backend/gen/codevault/support/v1"
	"github.com/Trol/Codevault/backend/internal/ratelimit"
	"github.com/Trol/Codevault/backend/internal/support"
	"github.com/Trol/Codevault/backend/internal/testdb"
	"github.com/Trol/Codevault/backend/internal/testredis"
)

type allowAll struct{}

func (allowAll) Allow(context.Context, string) (bool, error) { return true, nil }

var clock = time.Date(2026, 12, 7, 10, 0, 0, 0, time.UTC)

func fixedNow() time.Time { return clock }

func wantCode(t *testing.T, err error, want codes.Code) {
	t.Helper()
	if got := status.Code(err); got != want {
		t.Fatalf("code = %v (%v), want %v", got, err, want)
	}
}

type fixture struct {
	pool  *pgxpool.Pool
	c     supportv1.SupportServiceClient
	alice context.Context
	bob   context.Context
}

func newFixture(t *testing.T, limiter support.Limiter) fixture {
	t.Helper()
	pool := testdb.Pool(t, testdb.Start(t))
	return fixture{
		pool:  pool,
		c:     testdb.SupportClient(t, pool, limiter, fixedNow),
		alice: testdb.WithSession(context.Background(), testdb.NewSession(t, pool, "alice", time.Hour)),
		bob:   testdb.WithSession(context.Background(), testdb.NewSession(t, pool, "bob", time.Hour)),
	}
}

func TestCreateTicketGetsMockReply(t *testing.T) {
	f := newFixture(t, allowAll{})
	body := "My key <script>alert(1)</script>\n=HYPERLINK(\"x\")"
	created, err := f.c.CreateTicket(f.alice, &supportv1.CreateTicketRequest{Subject: "Key not working", Body: body})
	if err != nil {
		t.Fatal(err)
	}
	if created.Ticket.Status != supportv1.TicketStatus_TICKET_STATUS_ANSWERED || !strings.HasPrefix(created.Ticket.Id, "tkt-") {
		t.Fatalf("ticket = %+v", created.Ticket)
	}
	got, err := f.c.GetTicket(f.alice, &supportv1.GetTicketRequest{Id: created.Ticket.Id})
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Messages) != 2 {
		t.Fatalf("messages = %+v", got.Messages)
	}
	user, reply := got.Messages[0], got.Messages[1]
	if user.Author != supportv1.MessageAuthor_MESSAGE_AUTHOR_USER || user.Body != body {
		t.Fatalf("user message = %+v", user)
	}
	if reply.Author != supportv1.MessageAuthor_MESSAGE_AUTHOR_SUPPORT || reply.Body != support.MockReply {
		t.Fatalf("reply = %+v", reply)
	}
	if d := reply.CreatedAt.AsTime().Sub(user.CreatedAt.AsTime()); d != time.Second {
		t.Fatalf("reply came %v after the message, want 1s", d)
	}
	list, err := f.c.ListTickets(f.alice, &supportv1.ListTicketsRequest{})
	if err != nil || len(list.Tickets) != 1 || list.Tickets[0].Subject != "Key not working" {
		t.Fatalf("list = %+v, %v", list, err)
	}
}

func TestReplyAndClose(t *testing.T) {
	f := newFixture(t, allowAll{})
	created, err := f.c.CreateTicket(f.alice, &supportv1.CreateTicketRequest{Subject: "s", Body: "b"})
	if err != nil {
		t.Fatal(err)
	}
	id := created.Ticket.Id
	replied, err := f.c.Reply(f.alice, &supportv1.ReplyRequest{Id: id, Body: "more"})
	if err != nil {
		t.Fatal(err)
	}
	if replied.Ticket.Status != supportv1.TicketStatus_TICKET_STATUS_ANSWERED {
		t.Fatalf("status after reply = %v", replied.Ticket.Status)
	}
	got, err := f.c.GetTicket(f.alice, &supportv1.GetTicketRequest{Id: id})
	if err != nil || len(got.Messages) != 4 || got.Messages[2].Body != "more" || got.Messages[3].Body != support.MockReply {
		t.Fatalf("thread = %+v, %v", got, err)
	}
	closed, err := f.c.CloseTicket(f.alice, &supportv1.CloseTicketRequest{Id: id})
	if err != nil || closed.Ticket.Status != supportv1.TicketStatus_TICKET_STATUS_CLOSED {
		t.Fatalf("close = %+v, %v", closed, err)
	}
	_, err = f.c.Reply(f.alice, &supportv1.ReplyRequest{Id: id, Body: "again"})
	wantCode(t, err, codes.FailedPrecondition)
}

func TestOtherUsersTicketIsNotFound(t *testing.T) {
	f := newFixture(t, allowAll{})
	created, err := f.c.CreateTicket(f.alice, &supportv1.CreateTicketRequest{Subject: "s", Body: "b"})
	if err != nil {
		t.Fatal(err)
	}
	id := created.Ticket.Id
	_, err = f.c.GetTicket(f.bob, &supportv1.GetTicketRequest{Id: id})
	wantCode(t, err, codes.NotFound)
	_, err = f.c.Reply(f.bob, &supportv1.ReplyRequest{Id: id, Body: "x"})
	wantCode(t, err, codes.NotFound)
	_, err = f.c.CloseTicket(f.bob, &supportv1.CloseTicketRequest{Id: id})
	wantCode(t, err, codes.NotFound)
	list, err := f.c.ListTickets(f.bob, &supportv1.ListTicketsRequest{})
	if err != nil || len(list.Tickets) != 0 {
		t.Fatalf("bob's list = %+v, %v", list, err)
	}
	_, err = f.c.ListTickets(context.Background(), &supportv1.ListTicketsRequest{})
	wantCode(t, err, codes.Unauthenticated)
}

func TestTicketLengthLimits(t *testing.T) {
	f := newFixture(t, allowAll{})
	_, err := f.c.CreateTicket(f.alice, &supportv1.CreateTicketRequest{Subject: strings.Repeat("s", 121), Body: "b"})
	wantCode(t, err, codes.InvalidArgument)
	_, err = f.c.CreateTicket(f.alice, &supportv1.CreateTicketRequest{Subject: "s", Body: strings.Repeat("b", 4001)})
	wantCode(t, err, codes.InvalidArgument)
	created, err := f.c.CreateTicket(f.alice, &supportv1.CreateTicketRequest{Subject: strings.Repeat("ś", 120), Body: strings.Repeat("ž", 4000)})
	if err != nil {
		t.Fatal(err)
	}
	_, err = f.c.Reply(f.alice, &supportv1.ReplyRequest{Id: created.Ticket.Id, Body: strings.Repeat("b", 4001)})
	wantCode(t, err, codes.InvalidArgument)
}

func TestTicketWritesRateLimited(t *testing.T) {
	limiter := ratelimit.NewWindow(testredis.Start(t), support.WriteLimitPrefix, support.WriteLimit, support.WriteWindow)
	f := newFixture(t, limiter)
	created, err := f.c.CreateTicket(f.alice, &supportv1.CreateTicketRequest{Subject: "s", Body: "b"})
	if err != nil {
		t.Fatal(err)
	}
	for i := 2; i <= 10; i++ {
		if _, err := f.c.Reply(f.alice, &supportv1.ReplyRequest{Id: created.Ticket.Id, Body: "b"}); err != nil {
			t.Fatalf("write %d: %v", i, err)
		}
	}
	_, err = f.c.CreateTicket(f.alice, &supportv1.CreateTicketRequest{Subject: "s", Body: "b"})
	wantCode(t, err, codes.ResourceExhausted)
	if _, err := f.c.CreateTicket(f.bob, &supportv1.CreateTicketRequest{Subject: "s", Body: "b"}); err != nil {
		t.Fatalf("bob limited by alice's writes: %v", err)
	}
}
