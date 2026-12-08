//go:build integration

package sqli_test

import (
	"context"
	"encoding/base64"
	"regexp"
	"testing"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	supportv1 "github.com/Trol/Codevault/backend/gen/codevault/support/v1"
	walletv1 "github.com/Trol/Codevault/backend/gen/codevault/wallet/v1"
	"github.com/Trol/Codevault/backend/internal/ratelimit"
	"github.com/Trol/Codevault/backend/internal/testdb"
	"github.com/Trol/Codevault/backend/internal/testredis"
	"github.com/Trol/Codevault/backend/internal/wallet"
)

// TestSQLInjectionWallet feeds every payload as a redeem code and as a
// transactions cursor (raw and base64-wrapped): nothing is credited, and
// Redis keys hold only user ids.
func TestSQLInjectionWallet(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	rdb := testredis.Start(t)
	c := testdb.WalletClient(t, pool, ratelimit.NewWindow(rdb, wallet.RedeemLimitPrefix, 1000, time.Hour))
	alice := testdb.WithSession(ctx, testdb.NewSession(t, pool, "alice", time.Hour))
	before := accountCounts(ctx, t, pool)
	for _, p := range payloads {
		_, err := c.Redeem(alice, &walletv1.RedeemRequest{Code: p})
		if code := status.Code(err); code != codes.InvalidArgument {
			t.Errorf("Redeem.code %q: code = %v, want InvalidArgument", p, code)
		}
		for _, cursor := range []string{p, base64.RawURLEncoding.EncodeToString([]byte("1|" + p)),
			base64.RawURLEncoding.EncodeToString([]byte(p + "|wtx-000000000001"))} {
			res, err := c.ListTransactions(alice, &walletv1.ListTransactionsRequest{Cursor: cursor})
			if code := status.Code(err); code != codes.InvalidArgument && code != codes.OK {
				t.Errorf("ListTransactions.cursor %q: code = %v", cursor, code)
			}
			if err == nil && len(res.Transactions) != 0 {
				t.Errorf("ListTransactions.cursor %q: listed %d rows", cursor, len(res.Transactions))
			}
		}
	}
	for _, kind := range []walletv1.TransactionKind{-1, 6, 1 << 20} {
		_, err := c.ListTransactions(alice, &walletv1.ListTransactionsRequest{Kind: kind})
		if code := status.Code(err); code != codes.InvalidArgument {
			t.Errorf("ListTransactions.kind %d: code = %v, want InvalidArgument", kind, code)
		}
	}
	if after := accountCounts(ctx, t, pool); after != before {
		t.Errorf("row counts changed: %v -> %v", before, after)
	}
	keys, err := rdb.Keys(ctx, "*").Result()
	if err != nil {
		t.Fatal(err)
	}
	re := regexp.MustCompile(`^rl:redeem:alice$`)
	for _, k := range keys {
		if !re.MatchString(k) {
			t.Errorf("unexpected redis key %q", k)
		}
	}
}

type allowAll struct{}

func (allowAll) Allow(context.Context, string) (bool, error) { return true, nil }

// TestSQLInjectionSupport feeds every payload as a ticket subject, body and
// id: text is stored verbatim, and ids match nothing.
func TestSQLInjectionSupport(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t, testdb.Start(t))
	c := testdb.SupportClient(t, pool, allowAll{}, time.Now)
	alice := testdb.WithSession(ctx, testdb.NewSession(t, pool, "alice", time.Hour))
	bob := testdb.WithSession(ctx, testdb.NewSession(t, pool, "bob", time.Hour))
	keep, err := c.CreateTicket(bob, &supportv1.CreateTicketRequest{Subject: "keep", Body: "keep"})
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range payloads {
		for _, req := range []*supportv1.CreateTicketRequest{{Subject: p, Body: "b"}, {Subject: "s", Body: p}} {
			res, err := c.CreateTicket(alice, req)
			if status.Code(err) == codes.InvalidArgument {
				continue
			}
			if err != nil {
				t.Errorf("CreateTicket %q: %v", p, err)
				continue
			}
			var subject, body string
			if err := pool.QueryRow(ctx, `SELECT t.subject, m.body FROM support_tickets t
				JOIN ticket_messages m ON m.ticket_id = t._id AND m.author = 'user' WHERE t.public_id = $1`,
				res.Ticket.Id).Scan(&subject, &body); err != nil {
				t.Fatal(err)
			}
			if subject != req.Subject || body != req.Body {
				t.Errorf("CreateTicket %q: stored %q / %q", p, subject, body)
			}
		}
		before := accountCounts(ctx, t, pool)
		for _, id := range []string{p, "tkt-" + p} {
			_, err := c.GetTicket(alice, &supportv1.GetTicketRequest{Id: id})
			if code := status.Code(err); code != codes.InvalidArgument && code != codes.NotFound {
				t.Errorf("GetTicket.id %q: code = %v", id, code)
			}
			_, err = c.Reply(alice, &supportv1.ReplyRequest{Id: id, Body: "x"})
			if code := status.Code(err); code != codes.InvalidArgument && code != codes.NotFound {
				t.Errorf("Reply.id %q: code = %v", id, code)
			}
			_, err = c.CloseTicket(alice, &supportv1.CloseTicketRequest{Id: id})
			if code := status.Code(err); code != codes.InvalidArgument && code != codes.NotFound {
				t.Errorf("CloseTicket.id %q: code = %v", id, code)
			}
		}
		if after := accountCounts(ctx, t, pool); after != before {
			t.Errorf("id %q changed row counts: %v -> %v", p, before, after)
		}
	}
	got, err := c.GetTicket(bob, &supportv1.GetTicketRequest{Id: keep.Ticket.Id})
	if err != nil || got.Ticket.Status != supportv1.TicketStatus_TICKET_STATUS_ANSWERED || len(got.Messages) != 2 {
		t.Errorf("bob's ticket changed: %+v, %v", got, err)
	}
}
