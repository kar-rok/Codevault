package ratelimit

import (
	"context"
	"errors"
	"time"

	"github.com/redis/go-redis/v9"
)

var errNoRedis = errors.New("ratelimit: no redis")

// Window allows at most limit calls per key in each fixed window.
type Window struct {
	rdb    *redis.Client
	prefix string
	limit  int64
	window time.Duration
}

// NewWindow returns a limiter storing its counters under prefix + key. A nil
// rdb refuses every call.
func NewWindow(rdb *redis.Client, prefix string, limit int64, window time.Duration) *Window {
	return &Window{rdb: rdb, prefix: prefix, limit: limit, window: window}
}

// Allow counts one call for key and reports whether it is within the limit.
// Refused calls still count (fixed window, the TTL is never extended). A
// Redis failure refuses and returns the error, so callers fail closed.
func (w *Window) Allow(ctx context.Context, key string) (bool, error) {
	if w.rdb == nil {
		return false, errNoRedis
	}
	pipe := w.rdb.TxPipeline()
	count := pipe.Incr(ctx, w.prefix+key)
	pipe.ExpireNX(ctx, w.prefix+key, w.window)
	if _, err := pipe.Exec(ctx); err != nil {
		return false, err
	}
	return count.Val() <= w.limit, nil
}
