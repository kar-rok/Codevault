//go:build integration

package ratelimit_test

import (
	"context"
	"testing"
	"time"

	"github.com/Trol/Codevault/backend/internal/ratelimit"
	"github.com/Trol/Codevault/backend/internal/testredis"
)

func TestWindowLimitsPerKey(t *testing.T) {
	ctx := context.Background()
	rdb := testredis.Start(t)
	w := ratelimit.NewWindow(rdb, "rl:test:", 2, time.Minute)
	for i := 1; i <= 2; i++ {
		if ok, err := w.Allow(ctx, "u1"); !ok || err != nil {
			t.Fatalf("call %d: ok=%v err=%v", i, ok, err)
		}
	}
	if ok, err := w.Allow(ctx, "u1"); ok || err != nil {
		t.Fatalf("3rd call: ok=%v err=%v", ok, err)
	}
	if ok, _ := w.Allow(ctx, "u2"); !ok {
		t.Fatal("other key denied")
	}
	ttl, err := rdb.TTL(ctx, "rl:test:u1").Result()
	if err != nil || ttl <= 0 || ttl > time.Minute {
		t.Fatalf("ttl = %v, %v", ttl, err)
	}
}

func TestWindowRedisDownErrors(t *testing.T) {
	rdb := testredis.Start(t)
	w := ratelimit.NewWindow(rdb, "rl:test:", 2, time.Minute)
	if err := rdb.Close(); err != nil {
		t.Fatal(err)
	}
	if ok, err := w.Allow(context.Background(), "u1"); ok || err == nil {
		t.Fatalf("ok=%v err=%v, want refusal with error", ok, err)
	}
	if ok, err := ratelimit.NewWindow(nil, "rl:test:", 2, time.Minute).Allow(context.Background(), "u1"); ok || err == nil {
		t.Fatalf("nil redis: ok=%v err=%v", ok, err)
	}
}
