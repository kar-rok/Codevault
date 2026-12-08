// Package support stores users' support tickets. No one answers them: each
// user message gets a fixed mock reply, written in the same transaction.
package support

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/publicid"
)

// MockReply answers every user message.
const MockReply = "Thanks for reaching out! This is a demo shop, so no one reads tickets, " +
	"but your message was received. Any order issue here is test data only."

const (
	welcomeSubject = "Welcome to Codevault"
	welcomeBody    = "Hi! This is your private demo account. Everything you do here is yours alone " +
		"and resets when you sign in again. Try a redeem code, open a ticket, or turn on 2FA."
	// replyDelay keeps the mock reply after the message it answers.
	replyDelay = time.Second
)

// CreateWelcomeTicket opens the answered welcome ticket a demo user starts with.
func CreateWelcomeTicket(ctx context.Context, tx pgx.Tx, userID string, now time.Time) error {
	q := db.New(tx)
	t, err := q.CreateTicket(ctx, db.CreateTicketParams{
		PublicID: publicid.New("tkt"), UserID: userID, Subject: welcomeSubject, Status: db.TicketStatusAnswered,
		CreatedAt: at(now),
	})
	if err != nil {
		return fmt.Errorf("support: welcome ticket: %w", err)
	}
	return addMessage(ctx, q, t.ID, db.TicketAuthorSupport, welcomeBody, now)
}

// addExchange stores a user message and the mock reply, and marks the ticket answered.
func addExchange(ctx context.Context, q *db.Queries, ticketID uuid.UUID, body string, now time.Time) error {
	if err := addMessage(ctx, q, ticketID, db.TicketAuthorUser, body, now); err != nil {
		return err
	}
	repliedAt := now.Add(replyDelay)
	if err := addMessage(ctx, q, ticketID, db.TicketAuthorSupport, MockReply, repliedAt); err != nil {
		return err
	}
	return q.SetTicketStatus(ctx, db.SetTicketStatusParams{
		TicketID: ticketID, Status: db.TicketStatusAnswered, UpdatedAt: at(repliedAt),
	})
}

func addMessage(ctx context.Context, q *db.Queries, ticketID uuid.UUID, author db.TicketAuthor, body string, when time.Time) error {
	return q.AddTicketMessage(ctx, db.AddTicketMessageParams{
		TicketID: ticketID, Author: author, Body: body, CreatedAt: at(when),
	})
}

// after keeps a thread in order: the last mock reply is dated a second
// ahead, so a quick follow-up would otherwise sort before it.
func after(now, last time.Time) time.Time {
	if now.After(last) {
		return now
	}
	return last.Add(time.Millisecond)
}

func at(t time.Time) pgtype.Timestamptz { return pgtype.Timestamptz{Time: t, Valid: true} }
