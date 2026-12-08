package orders

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/wallet"
)

// StripeOutcome is what settling a succeeded PaymentIntent did.
type StripeOutcome int

const (
	StripeFulfilled StripeOutcome = iota + 1
	StripeAlreadyFulfilled
	// StripeNeedsRefund: paid but no keys; the caller refunds through Stripe.
	StripeNeedsRefund
	StripeDuplicateEvent
)

type StripeSettlement struct {
	OrderID string
	Outcome StripeOutcome
}

// TopUpOutcome is what crediting a top-up PaymentIntent did.
type TopUpOutcome int

const (
	TopUpCredited TopUpOutcome = iota + 1
	TopUpDuplicate
	// TopUpUserGone: the user was deleted (an expired demo); the caller refunds.
	TopUpUserGone
)

// TopUp is a succeeded top-up PaymentIntent. EventID is empty when the
// buyer's return page credits it instead of the webhook.
type TopUp struct {
	UserID          string
	Cents           int32
	PaymentIntentID string
	EventID         string
}

// EmailClaim is the right to send an order's purchase emails, with the access
// token they carry. Already means another caller holds it.
type EmailClaim struct {
	Token   string
	Already bool
}

// topUpCents are the only amounts the balance page offers.
var topUpCents = map[int32]bool{500: true, 1000: true, 2500: true, 5000: true}

const uniqueViolation = "23505"

// AttachPaymentIntent records the order's one PaymentIntent and extends its
// hold to StripeHoldTTL. Attaching the same intent again is a no-op.
func (s *Store) AttachPaymentIntent(ctx context.Context, orderID, paymentIntentID string) error {
	return s.inTx(ctx, func(q *db.Queries) error {
		order, err := lockOrder(ctx, q, orderID)
		if err != nil {
			return err
		}
		if order.Status != statusIncomplete || Method(order.Method) != MethodStripe {
			return fmt.Errorf("%w: order %s is a %s %s order", ErrConflict, orderID, order.Status, order.Method)
		}
		if order.PaymentIntentID.Valid {
			if order.PaymentIntentID.String == paymentIntentID {
				return nil
			}
			return fmt.Errorf("%w: order %s already has a payment intent", ErrConflict, orderID)
		}
		err = q.SetOrderPaymentIntent(ctx, db.SetOrderPaymentIntentParams{
			PaymentIntentID: pgtype.Text{String: paymentIntentID, Valid: true}, OrderID: order.ID,
		})
		if isUniqueViolation(err) {
			return fmt.Errorf("%w: payment intent belongs to another order", ErrConflict)
		}
		if err != nil || !order.HoldID.Valid {
			return err
		}
		return q.ExtendHold(ctx, db.ExtendHoldParams{ExpiresAt: timestamptz(s.now().Add(StripeHoldTTL)), HoldID: order.HoldID.UUID})
	})
}

// SettleStripeOrder settles the order paid by a succeeded PaymentIntent, once
// per eventID ("" = no event: the return page). An incomplete order with its
// stock still held is fulfilled with cashback; one that can't get its keys,
// or whose discount code the same email used meanwhile, becomes
// paid_unfulfilled and needs a refund.
func (s *Store) SettleStripeOrder(ctx context.Context, paymentIntentID, eventID string) (StripeSettlement, error) {
	var res StripeSettlement
	touched := map[string]bool{}
	err := s.inPgxTx(ctx, func(tx pgx.Tx) error {
		q := db.New(tx)
		intent := pgtype.Text{String: paymentIntentID, Valid: true}
		if err := lockOrderDiscount(ctx, q, func() (db.GetOrderDiscountRow, error) {
			d, err := q.GetOrderDiscountByPaymentIntent(ctx, intent)
			return db.GetOrderDiscountRow(d), err
		}); err != nil {
			return err
		}
		order, err := q.LockOrderByPaymentIntent(ctx, intent)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		res.OrderID = order.PublicID
		fresh, err := recordEvent(ctx, q, eventID)
		if err != nil || !fresh {
			res.Outcome = StripeDuplicateEvent
			return err
		}
		if res.Outcome, err = settleStripe(ctx, tx, db.LockOrderByPublicIDRow(order), touched); err != nil {
			return err
		}
		if res.Outcome == StripeNeedsRefund && eventID != "" {
			// Left unrecorded so Stripe's retry refunds again if the caller's refund call failed.
			return q.DeleteStripeEvent(ctx, eventID)
		}
		return nil
	})
	if err != nil {
		return StripeSettlement{}, err
	}
	s.invalidate(ctx, touched)
	return res, nil
}

func settleStripe(ctx context.Context, tx pgx.Tx, order db.LockOrderByPublicIDRow, touched map[string]bool) (StripeOutcome, error) {
	q := db.New(tx)
	// A superseded (declined) order has no held keys left to sell.
	reason := reasonOutOfStock
	switch order.Status {
	case statusFulfilled:
		return StripeAlreadyFulfilled, nil
	case statusPaidUnfulfilled:
		return StripeNeedsRefund, nil
	case statusIncomplete:
		ok, why, err := fulfilUnlessCodeTaken(ctx, tx, order, touched)
		if err != nil {
			return 0, err
		}
		reason = why
		if ok {
			return StripeFulfilled, creditCashback(ctx, tx, order.UserID, order.TotalCents, order.PublicID)
		}
		if order.HoldID.Valid {
			if err := releaseAll(ctx, q, order.HoldID.UUID, touched); err != nil {
				return 0, err
			}
		}
	}
	if err := setOrderStatus(ctx, q, order.ID, statusPaidUnfulfilled, reason); err != nil {
		return 0, err
	}
	return StripeNeedsRefund, q.DetachOrderHold(ctx, order.ID)
}

// fulfilUnlessCodeTaken fulfils order, or reports why it could not:
// reasonDiscountUsed or reasonOutOfStock.
func fulfilUnlessCodeTaken(ctx context.Context, tx pgx.Tx, order db.LockOrderByPublicIDRow, touched map[string]bool) (bool, string, error) {
	taken, err := codeTaken(ctx, db.New(tx), order)
	if err != nil {
		return false, "", err
	}
	if taken {
		return false, reasonDiscountUsed, nil
	}
	ok, err := tryFulfil(ctx, tx, order.ID, order.HoldID, touched)
	return ok, reasonOutOfStock, err
}

// PayWithWallet pays userID's incomplete wallet order from their balance:
// debit, keys and cashback commit together or not at all. An order whose
// discount code the same email used meanwhile is declined without a debit
// and answers ErrConflict.
func (s *Store) PayWithWallet(ctx context.Context, orderID, userID string) error {
	touched := map[string]bool{}
	taken := false
	err := s.inPgxTx(ctx, func(tx pgx.Tx) error {
		q := db.New(tx)
		if err := lockOrderDiscount(ctx, q, func() (db.GetOrderDiscountRow, error) { return q.GetOrderDiscount(ctx, orderID) }); err != nil {
			return err
		}
		order, err := lockOrder(ctx, q, orderID)
		if err != nil {
			return err
		}
		if !order.UserID.Valid || order.UserID.String != userID {
			return ErrNotFound
		}
		if order.Status != statusIncomplete || Method(order.Method) != MethodWallet {
			return fmt.Errorf("%w: order %s is a %s %s order", ErrConflict, orderID, order.Status, order.Method)
		}
		if taken, err = codeTaken(ctx, q, order); err != nil {
			return err
		}
		if taken {
			return declineTaken(ctx, q, order, touched)
		}
		if err := debit(ctx, tx, userID, order.TotalCents, order.PublicID); err != nil {
			return err
		}
		if err := fulfil(ctx, q, order.ID, order.HoldID, touched); err != nil {
			return err
		}
		return creditCashback(ctx, tx, order.UserID, order.TotalCents, order.PublicID)
	})
	if err != nil {
		return err
	}
	s.invalidate(ctx, touched)
	if taken {
		return fmt.Errorf("%w: order %s: %w", ErrConflict, orderID, ErrCodeUsed)
	}
	return nil
}

func debit(ctx context.Context, tx pgx.Tx, userID string, cents int32, orderID string) error {
	if cents <= 0 {
		return nil
	}
	err := wallet.Debit(ctx, tx, userID, int64(cents), orderID)
	if errors.Is(err, wallet.ErrInsufficientFunds) {
		return ErrInsufficient
	}
	return err
}

// CreditTopUp credits a succeeded top-up once per PaymentIntent and event.
// A missing user records nothing, so a retried webhook refunds again.
func (s *Store) CreditTopUp(ctx context.Context, in TopUp) (TopUpOutcome, error) {
	if !topUpCents[in.Cents] || in.UserID == "" || in.PaymentIntentID == "" {
		return 0, fmt.Errorf("%w: top-up of %d cents", ErrInvalid, in.Cents)
	}
	var outcome TopUpOutcome
	err := s.inPgxTx(ctx, func(tx pgx.Tx) error {
		q := db.New(tx)
		_, err := q.LockTopUpUser(ctx, in.UserID)
		if errors.Is(err, pgx.ErrNoRows) {
			outcome = TopUpUserGone
			return nil
		}
		if err != nil {
			return err
		}
		outcome = TopUpDuplicate
		fresh, err := recordEvent(ctx, q, in.EventID)
		if err != nil || !fresh {
			return err
		}
		credited, err := q.TopUpCredited(ctx, pgtype.Text{String: in.PaymentIntentID, Valid: true})
		if err != nil || credited {
			return err
		}
		if err := creditTopUp(ctx, tx, in); err != nil {
			return err
		}
		outcome = TopUpCredited
		return nil
	})
	if err != nil {
		return 0, err
	}
	return outcome, nil
}

// creditTopUp goes through wallet.Credit, which has no PaymentIntent
// parameter, then tags the new row; its UNIQUE backs the duplicate check.
func creditTopUp(ctx context.Context, tx pgx.Tx, in TopUp) error {
	if err := wallet.Credit(ctx, tx, in.UserID, wallet.KindTopUp, int64(in.Cents), ""); err != nil {
		return err
	}
	tagged, err := db.New(tx).TagNewTopUp(ctx, db.TagNewTopUpParams{
		PaymentIntentID: pgtype.Text{String: in.PaymentIntentID, Valid: true}, UserID: in.UserID,
	})
	if err != nil {
		return err
	}
	if tagged != 1 {
		return fmt.Errorf("orders: tagged %d untagged top-ups, want 1", tagged)
	}
	return nil
}

// ClaimPurchaseEmail gives the first caller for a fulfilled order a fresh
// access token for its emails; every later caller gets Already.
func (s *Store) ClaimPurchaseEmail(ctx context.Context, orderID string) (EmailClaim, error) {
	token, hash := newAccessToken()
	q := db.New(s.pool)
	claimed, err := q.ClaimOrderEmail(ctx, db.ClaimOrderEmailParams{EmailTokenHash: hash, PublicID: orderID})
	if err != nil {
		return EmailClaim{}, err
	}
	if claimed == 1 {
		return EmailClaim{Token: token}, nil
	}
	state, err := q.GetOrderEmailState(ctx, orderID)
	if errors.Is(err, pgx.ErrNoRows) {
		return EmailClaim{}, ErrNotFound
	}
	if err != nil {
		return EmailClaim{}, err
	}
	if state.EmailedAt.Valid {
		return EmailClaim{Already: true}, nil
	}
	return EmailClaim{}, fmt.Errorf("%w: order %s is %s", ErrConflict, orderID, state.Status)
}

func lockOrder(ctx context.Context, q *db.Queries, orderID string) (db.LockOrderByPublicIDRow, error) {
	order, err := q.LockOrderByPublicID(ctx, orderID)
	if errors.Is(err, pgx.ErrNoRows) {
		return order, ErrNotFound
	}
	return order, err
}

// recordEvent stores a Stripe event id; false means it was already handled.
// No event id (the return page) always counts as fresh.
func recordEvent(ctx context.Context, q *db.Queries, eventID string) (bool, error) {
	if eventID == "" {
		return true, nil
	}
	n, err := q.InsertStripeEvent(ctx, eventID)
	return n == 1, err
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == uniqueViolation
}
