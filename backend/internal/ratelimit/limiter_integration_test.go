//go:build integration

package ratelimit_test

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/Trol/Codevault/backend/internal/ratelimit"
	"github.com/Trol/Codevault/backend/internal/testredis"
)

// noCap keeps the monthly cap out of the way of the per-address and per-IP tests.
const noCap = 1000

func TestEmailLimit(t *testing.T) {
	ctx := context.Background()
	l := ratelimit.New(testredis.Start(t), noCap, time.Now)
	for i := 1; i <= 3; i++ {
		if !l.Allow(ctx, "a@example.com", "") {
			t.Fatalf("call %d denied", i)
		}
	}
	if l.Allow(ctx, "a@example.com", "") {
		t.Fatal("4th call allowed")
	}
	if !l.Allow(ctx, "b@example.com", "") {
		t.Fatal("other address denied")
	}
}

func TestEmailCaseInsensitive(t *testing.T) {
	ctx := context.Background()
	l := ratelimit.New(testredis.Start(t), noCap, time.Now)
	for _, e := range []string{"a@example.com", "A@Example.com", " a@EXAMPLE.com "} {
		if !l.Allow(ctx, e, "") {
			t.Fatalf("%q denied early", e)
		}
	}
	if l.Allow(ctx, "A@EXAMPLE.COM", "") {
		t.Fatal("4th case variant allowed")
	}
}

func TestIPLimitAcrossAddresses(t *testing.T) {
	ctx := context.Background()
	l := ratelimit.New(testredis.Start(t), noCap, time.Now)
	for i := 1; i <= 10; i++ {
		if !l.Allow(ctx, fmt.Sprintf("u%d@example.com", i), "9.9.9.9") {
			t.Fatalf("call %d denied", i)
		}
	}
	if l.Allow(ctx, "u11@example.com", "9.9.9.9") {
		t.Fatal("11th call from the IP allowed")
	}
	if !l.Allow(ctx, "u12@example.com", "8.8.8.8") {
		t.Fatal("other IP denied")
	}
}

func TestRedisDownFailsClosed(t *testing.T) {
	rdb := testredis.Start(t)
	l := ratelimit.New(rdb, noCap, time.Now)
	if err := rdb.Close(); err != nil {
		t.Fatal(err)
	}
	if l.Allow(context.Background(), "a@example.com", "1.2.3.4") {
		t.Fatal("allowed with redis closed")
	}
}

func TestIPv6KeyedBySlash64(t *testing.T) {
	ctx := context.Background()
	l := ratelimit.New(testredis.Start(t), noCap, time.Now)
	for i := 1; i <= 10; i++ {
		ip := fmt.Sprintf("2001:db8:1:2::%x", i)
		if !l.Allow(ctx, fmt.Sprintf("u%d@example.com", i), ip) {
			t.Fatalf("call %d denied", i)
		}
	}
	if l.Allow(ctx, "x@example.com", "2001:db8:1:2:ffff::1") {
		t.Fatal("same /64 did not share the counter")
	}
	if !l.Allow(ctx, "y@example.com", "2001:db8:1:3::1") {
		t.Fatal("different /64 was limited")
	}
}

func at(t time.Time) func() time.Time { return func() time.Time { return t } }

func TestMonthlyCap(t *testing.T) {
	ctx := context.Background()
	rdb := testredis.Start(t)
	dec := time.Date(2026, 12, 31, 23, 0, 0, 0, time.UTC)
	l := ratelimit.New(rdb, 2, at(dec))
	for i := 1; i <= 2; i++ {
		if !l.Allow(ctx, fmt.Sprintf("u%d@example.com", i), fmt.Sprintf("9.9.9.%d", i)) {
			t.Fatalf("call %d denied", i)
		}
	}
	if l.Allow(ctx, "u3@example.com", "9.9.9.3") {
		t.Fatal("3rd email this month allowed")
	}
	next := ratelimit.New(rdb, 2, at(dec.Add(2*time.Hour)))
	if !next.Allow(ctx, "u4@example.com", "9.9.9.4") {
		t.Fatal("first email of the next month denied")
	}
}

func TestMonthlyCapNotCountedWhenLimited(t *testing.T) {
	ctx := context.Background()
	rdb := testredis.Start(t)
	now := time.Date(2026, 12, 4, 12, 0, 0, 0, time.UTC)
	l := ratelimit.New(rdb, noCap, at(now))
	for range 4 {
		l.Allow(ctx, "a@example.com", "")
	}
	got, err := rdb.Get(ctx, "rl:email:month:2026-12").Int()
	if err != nil {
		t.Fatal(err)
	}
	if got != 3 {
		t.Fatalf("monthly count = %d, want 3 (the limited call must not count)", got)
	}
}

func TestMonthlyCapZeroDeniesAll(t *testing.T) {
	l := ratelimit.New(testredis.Start(t), 0, time.Now)
	if l.Allow(context.Background(), "a@example.com", "1.2.3.4") {
		t.Fatal("allowed with cap 0")
	}
}

func TestMonthlyKeyExpiresAfterTheMonth(t *testing.T) {
	ctx := context.Background()
	rdb := testredis.Start(t)
	now := time.Now().UTC()
	l := ratelimit.New(rdb, noCap, at(now))
	l.Allow(ctx, "a@example.com", "")
	ttl, err := rdb.TTL(ctx, "rl:email:month:"+now.Format("2006-01")).Result()
	if err != nil {
		t.Fatal(err)
	}
	nextMonth := time.Date(now.Year(), now.Month()+1, 1, 0, 0, 0, 0, time.UTC)
	if ttl <= 0 || ttl > time.Until(nextMonth)+time.Hour+time.Minute {
		t.Fatalf("ttl = %v, want until the next month plus an hour", ttl)
	}
}
