// Package ratelimit limits magic-link requests per address and per client IP
// with fixed windows in Redis, under a site-wide monthly email cap.
package ratelimit

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"log"
	"net"
	"strings"
	"time"

	"github.com/redis/go-redis/v9"
)

const (
	emailLimit  = 3
	emailWindow = 900 * time.Second
	ipLimit     = 10
	ipWindow    = 3600 * time.Second
	// monthSlack keeps the monthly counter a little past the month end, so a
	// clock skew between instances cannot reset it early.
	monthSlack = time.Hour
)

// Limiter counts requests in Redis.
type Limiter struct {
	rdb        *redis.Client
	monthlyCap int64
	now        func() time.Time
}

// New returns a limiter over rdb that allows at most monthlyCap emails per
// calendar month (UTC), site-wide.
func New(rdb *redis.Client, monthlyCap int64, now func() time.Time) *Limiter {
	return &Limiter{rdb: rdb, monthlyCap: monthlyCap, now: now}
}

// Allow counts one request for the address and, when ip is not empty, for the
// IP. Denied calls still count toward both windows (intentional: fixed window,
// the TTL is never extended). IPv6 addresses are keyed by their /64. Only a
// request that passes both counts toward the monthly cap. It reports false
// once any limit is exceeded, and on any Redis error (fail-closed). Errors are
// logged without the address.
func (l *Limiter) Allow(ctx context.Context, email, ip string) bool {
	return l.withinWindows(ctx, email, ip) && l.withinMonthlyCap(ctx)
}

func (l *Limiter) withinWindows(ctx context.Context, email, ip string) bool {
	sum := sha256.Sum256([]byte(strings.ToLower(strings.TrimSpace(email))))
	emailKey := "rl:email:" + hex.EncodeToString(sum[:])

	pipe := l.rdb.TxPipeline()
	emailCount := pipe.Incr(ctx, emailKey)
	pipe.ExpireNX(ctx, emailKey, emailWindow)
	var ipCount *redis.IntCmd
	if ipKey := ipKey(ip); ipKey != "" {
		ipCount = pipe.Incr(ctx, ipKey)
		pipe.ExpireNX(ctx, ipKey, ipWindow)
	}
	if _, err := pipe.Exec(ctx); err != nil {
		log.Printf("ratelimit: redis: %v", err)
		return false
	}
	if emailCount.Val() > emailLimit {
		return false
	}
	return ipCount == nil || ipCount.Val() <= ipLimit
}

func (l *Limiter) withinMonthlyCap(ctx context.Context) bool {
	now := l.now().UTC()
	key := "rl:email:month:" + now.Format("2006-01")
	monthEnd := time.Date(now.Year(), now.Month()+1, 1, 0, 0, 0, 0, time.UTC)
	pipe := l.rdb.TxPipeline()
	count := pipe.Incr(ctx, key)
	pipe.ExpireAt(ctx, key, monthEnd.Add(monthSlack))
	if _, err := pipe.Exec(ctx); err != nil {
		log.Printf("ratelimit: redis: %v", err)
		return false
	}
	return count.Val() <= l.monthlyCap
}

// ipKey returns the Redis key for ip, or "" when ip is empty or invalid.
// IPv6 addresses collapse to their /64 so one subnet cannot rotate addresses.
func ipKey(raw string) string {
	ip := net.ParseIP(raw)
	if ip == nil {
		return ""
	}
	if v4 := ip.To4(); v4 != nil {
		return "rl:ip:" + v4.String()
	}
	return "rl:ip:" + ip.Mask(net.CIDRMask(64, 128)).String() + "/64"
}
