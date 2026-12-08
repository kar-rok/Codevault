package wallet

import (
	"context"
	"encoding/base64"
	"errors"
	"log"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/types/known/timestamppb"

	walletv1 "github.com/Trol/Codevault/backend/gen/codevault/wallet/v1"
	"github.com/Trol/Codevault/backend/internal/db"
	"github.com/Trol/Codevault/backend/internal/session"
)

const (
	// PageSize is the number of rows per ListTransactions page.
	PageSize = 20
	// RedeemLimitPrefix, RedeemLimit and RedeemWindow: 5 redeem attempts per
	// user per 10 minutes, counted in Redis under rl:redeem:<userId>.
	RedeemLimitPrefix = "rl:redeem:"
	RedeemLimit       = 5
	RedeemWindow      = 10 * time.Minute
)

// Limiter counts one call for key; an error means the limiter is down.
type Limiter interface {
	Allow(ctx context.Context, key string) (bool, error)
}

// Service implements walletv1.WalletServiceServer.
type Service struct {
	walletv1.UnimplementedWalletServiceServer
	pool    *pgxpool.Pool
	limiter Limiter
}

// NewService returns a wallet service. A nil limiter refuses every Redeem.
func NewService(pool *pgxpool.Pool, limiter Limiter) *Service {
	return &Service{pool: pool, limiter: limiter}
}

var (
	errCodeNotValid = status.Error(codes.InvalidArgument, "code not valid")
	errBadCursor    = status.Error(codes.InvalidArgument, "invalid cursor")
	errInternal     = status.Error(codes.Internal, "internal error")
)

func internal(op string, err error) error {
	log.Printf("wallet: %s: %v", op, err)
	return errInternal
}

func (s *Service) GetBalance(ctx context.Context, _ *walletv1.GetBalanceRequest) (*walletv1.GetBalanceResponse, error) {
	userID, err := session.RequireUser(ctx)
	if err != nil {
		return nil, err
	}
	q := db.New(s.pool)
	balance, err := q.WalletBalance(ctx, userID)
	if err != nil {
		return nil, internal("balance", err)
	}
	cashback, err := q.WalletKindTotal(ctx, db.WalletKindTotalParams{UserID: userID, Kind: db.WalletKindCashback})
	if err != nil {
		return nil, internal("cashback total", err)
	}
	return &walletv1.GetBalanceResponse{BalanceCents: balance, CashbackCents: cashback}, nil
}

func (s *Service) ListTransactions(ctx context.Context, req *walletv1.ListTransactionsRequest) (*walletv1.ListTransactionsResponse, error) {
	userID, err := session.RequireUser(ctx)
	if err != nil {
		return nil, err
	}
	p := db.ListWalletTransactionsParams{UserID: userID, MaxRows: PageSize + 1}
	if k := req.GetKind(); k != walletv1.TransactionKind_TRANSACTION_KIND_UNSPECIFIED {
		p.Kind = db.NullWalletKind{WalletKind: kindFromProto[k], Valid: true}
	}
	if req.GetCursor() != "" {
		at, id, ok := decodeCursor(req.GetCursor())
		if !ok {
			return nil, errBadCursor
		}
		p.BeforeCreatedAt = pgtype.Timestamptz{Time: at, Valid: true}
		p.BeforePublicID = pgtype.Text{String: id, Valid: true}
	}
	rows, err := db.New(s.pool).ListWalletTransactions(ctx, p)
	if err != nil {
		return nil, internal("list", err)
	}
	res := &walletv1.ListTransactionsResponse{}
	if len(rows) > PageSize {
		rows = rows[:PageSize]
		last := rows[len(rows)-1]
		res.NextCursor = encodeCursor(last.CreatedAt.Time, last.PublicID)
	}
	for _, r := range rows {
		res.Transactions = append(res.Transactions, transactionToProto(r))
	}
	return res, nil
}

func (s *Service) Redeem(ctx context.Context, req *walletv1.RedeemRequest) (*walletv1.RedeemResponse, error) {
	userID, err := session.RequireUser(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.allowRedeem(ctx, userID); err != nil {
		return nil, err
	}
	var credited, balance int64
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var txErr error
		if credited, txErr = redeemCode(ctx, tx, userID, req.GetCode()); txErr != nil {
			return txErr
		}
		balance, txErr = db.New(tx).WalletBalance(ctx, userID)
		return txErr
	})
	switch {
	case errors.Is(err, errCodeNotValid):
		return nil, errCodeNotValid
	case err != nil:
		return nil, internal("redeem", err)
	}
	return &walletv1.RedeemResponse{CreditedCents: credited, BalanceCents: balance}, nil
}

func (s *Service) allowRedeem(ctx context.Context, userID string) error {
	if s.limiter == nil {
		return status.Error(codes.Unavailable, "try again later")
	}
	ok, err := s.limiter.Allow(ctx, userID)
	if err != nil {
		log.Printf("wallet: redeem limiter: %v", err)
		return status.Error(codes.Unavailable, "try again later")
	}
	if !ok {
		return status.Error(codes.ResourceExhausted, "too many attempts")
	}
	return nil
}

// redeemCode credits the code's amount once per user. The use row's primary
// key decides "already used": a concurrent second insert waits for the first
// and then inserts nothing.
func redeemCode(ctx context.Context, tx pgx.Tx, userID, code string) (int64, error) {
	q := db.New(tx)
	rc, err := q.FindRedeemCode(ctx, CodeHash(code))
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, errCodeNotValid
	}
	if err != nil {
		return 0, err
	}
	n, err := q.UseRedeemCode(ctx, db.UseRedeemCodeParams{CodeID: rc.ID, UserID: userID})
	if err != nil {
		return 0, err
	}
	if n == 0 {
		return 0, errCodeNotValid
	}
	cents := int64(rc.AmountCents)
	return cents, Credit(ctx, tx, userID, KindRedeem, cents, "")
}

var publicIDPattern = regexp.MustCompile(`^wtx-[a-z0-9]{12}$`)

// The cursor is opaque to clients: base64 of the last row's time and id.
func encodeCursor(at time.Time, id string) string {
	return base64.RawURLEncoding.EncodeToString([]byte(strconv.FormatInt(at.UnixMicro(), 10) + "|" + id))
}

func decodeCursor(c string) (time.Time, string, bool) {
	raw, err := base64.RawURLEncoding.DecodeString(c)
	if err != nil {
		return time.Time{}, "", false
	}
	micros, id, found := strings.Cut(string(raw), "|")
	if !found || !publicIDPattern.MatchString(id) {
		return time.Time{}, "", false
	}
	n, err := strconv.ParseInt(micros, 10, 64)
	if err != nil {
		return time.Time{}, "", false
	}
	return time.UnixMicro(n), id, true
}

var kindFromProto = map[walletv1.TransactionKind]db.WalletKind{
	walletv1.TransactionKind_TRANSACTION_KIND_TOP_UP:   db.WalletKindTopUp,
	walletv1.TransactionKind_TRANSACTION_KIND_PURCHASE: db.WalletKindPurchase,
	walletv1.TransactionKind_TRANSACTION_KIND_REFUND:   db.WalletKindRefund,
	walletv1.TransactionKind_TRANSACTION_KIND_CASHBACK: db.WalletKindCashback,
	walletv1.TransactionKind_TRANSACTION_KIND_REDEEM:   db.WalletKindRedeem,
}

var kindToProto = func() map[db.WalletKind]walletv1.TransactionKind {
	m := make(map[db.WalletKind]walletv1.TransactionKind, len(kindFromProto))
	for p, k := range kindFromProto {
		m[k] = p
	}
	return m
}()

func transactionToProto(r db.WalletTransaction) *walletv1.Transaction {
	return &walletv1.Transaction{
		Id:          r.PublicID,
		Kind:        kindToProto[r.Kind],
		AmountCents: int64(r.AmountCents),
		OrderId:     r.OrderID.String,
		CreatedAt:   timestamppb.New(r.CreatedAt.Time),
	}
}
