// Package wallet keeps each user's mock-money balance as a ledger of signed
// rows in cents. Credit and Debit run inside the caller's transaction, so a
// wallet change commits or rolls back with the order that caused it.
package wallet

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"math"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/publicid"
)

// Kind is the reason for a ledger row.
type Kind string

// Ledger row kinds. Purchases are the only debits.
const (
	KindTopUp    Kind = Kind(db.WalletKindTopUp)
	KindPurchase Kind = Kind(db.WalletKindPurchase)
	KindRefund   Kind = Kind(db.WalletKindRefund)
	KindCashback Kind = Kind(db.WalletKindCashback)
	KindRedeem   Kind = Kind(db.WalletKindRedeem)
)

// CashbackPercent of a paid order's total is credited to the buyer's wallet.
const CashbackPercent = 2

var (
	// ErrInsufficientFunds means the balance is below the debit.
	ErrInsufficientFunds = errors.New("wallet: insufficient funds")
	// ErrInvalidAmount means the amount is not a positive number of cents
	// that fits the ledger.
	ErrInvalidAmount = errors.New("wallet: invalid amount")
	// ErrInvalidKind means the kind cannot be credited.
	ErrInvalidKind = errors.New("wallet: invalid kind")
	// ErrUnknownUser means no user has the id.
	ErrUnknownUser = errors.New("wallet: unknown user")
)

// CashbackCents is the cashback for a paid order total, rounded down.
func CashbackCents(totalCents int64) int64 {
	if totalCents <= 0 {
		return 0
	}
	return totalCents * CashbackPercent / 100
}

// ReturnRefundCents is what a returned key of unitCents gives back: the price
// less its cashback rounded up. Cashback on an order total rounds down, so
// returning every key of an order never returns more than was paid.
func ReturnRefundCents(unitCents int64) int64 {
	if unitCents <= 0 {
		return 0
	}
	return unitCents - (unitCents*CashbackPercent+99)/100
}

// CodeHash is the stored form of a redeem code: the SHA-256 hex of the
// trimmed, upper-cased code.
func CodeHash(code string) string {
	sum := sha256.Sum256([]byte(strings.ToUpper(strings.TrimSpace(code))))
	return hex.EncodeToString(sum[:])
}

// Credit adds cents to the user's wallet. orderID is the order's public id,
// or empty.
func Credit(ctx context.Context, tx pgx.Tx, userID string, kind Kind, cents int64, orderID string) error {
	if !creditable(kind) {
		return ErrInvalidKind
	}
	if err := checkAmount(cents); err != nil {
		return err
	}
	q := db.New(tx)
	if err := lockUser(ctx, q, userID); err != nil {
		return err
	}
	return insert(ctx, q, userID, kind, cents, orderID)
}

// Debit takes cents from the user's wallet as a purchase, or returns
// ErrInsufficientFunds. The user's row stays locked until tx ends, so
// concurrent debits are checked one after another.
func Debit(ctx context.Context, tx pgx.Tx, userID string, cents int64, orderID string) error {
	if err := checkAmount(cents); err != nil {
		return err
	}
	q := db.New(tx)
	if err := lockUser(ctx, q, userID); err != nil {
		return err
	}
	balance, err := q.WalletBalance(ctx, userID)
	if err != nil {
		return fmt.Errorf("wallet: balance: %w", err)
	}
	if balance < cents {
		return ErrInsufficientFunds
	}
	return insert(ctx, q, userID, KindPurchase, -cents, orderID)
}

func creditable(k Kind) bool {
	switch k {
	case KindTopUp, KindRefund, KindCashback, KindRedeem:
		return true
	}
	return false
}

func checkAmount(cents int64) error {
	if cents <= 0 || cents > math.MaxInt32 {
		return ErrInvalidAmount
	}
	return nil
}

func lockUser(ctx context.Context, q *db.Queries, userID string) error {
	_, err := q.LockUserForWallet(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrUnknownUser
	}
	if err != nil {
		return fmt.Errorf("wallet: lock user: %w", err)
	}
	return nil
}

func insert(ctx context.Context, q *db.Queries, userID string, kind Kind, cents int64, orderID string) error {
	_, err := q.InsertWalletTransaction(ctx, db.InsertWalletTransactionParams{
		PublicID:    publicid.New("wtx"),
		UserID:      userID,
		Kind:        db.WalletKind(kind),
		AmountCents: int32(cents),
		OrderID:     pgtype.Text{String: orderID, Valid: orderID != ""},
	})
	if err != nil {
		return fmt.Errorf("wallet: insert: %w", err)
	}
	return nil
}
