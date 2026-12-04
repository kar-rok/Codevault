package main

import (
	"testing"

	"github.com/redis/go-redis/v9"
)

func TestRequireRedis(t *testing.T) {
	client := redis.NewClient(&redis.Options{Addr: "localhost:0"})
	t.Cleanup(func() { _ = client.Close() })
	cases := []struct {
		name    string
		env     string
		rdb     *redis.Client
		wantErr bool
	}{
		{"production without redis", "production", nil, true},
		{"production with redis", "production", client, false},
		{"development without redis", "development", nil, false},
		{"unset env without redis", "", nil, false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if err := requireRedis(c.env, c.rdb); (err != nil) != c.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, c.wantErr)
			}
		})
	}
}

func TestEmailMonthlyCap(t *testing.T) {
	cases := []struct {
		raw     string
		want    int64
		wantErr bool
	}{
		{"", 10, false},
		{"25", 25, false},
		{"0", 0, false},
		{"-1", 0, true},
		{"x", 0, true},
		{"1.5", 0, true},
	}
	for _, c := range cases {
		t.Run(c.raw, func(t *testing.T) {
			got, err := emailMonthlyCap(c.raw)
			if (err != nil) != c.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, c.wantErr)
			}
			if !c.wantErr && got != c.want {
				t.Fatalf("got %d, want %d", got, c.want)
			}
		})
	}
}
