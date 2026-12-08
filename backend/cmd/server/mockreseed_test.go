package main

import "testing"

func TestMockReseedDefaultsOffOutsideProduction(t *testing.T) {
	cases := []struct {
		name   string
		reseed string
		appEnv string
		want   bool
	}{
		{"unset in production", "", "production", true},
		{"unset in development", "", "development", false},
		{"unset without APP_ENV", "", "", false},
		{"false in production", "false", "production", false},
		{"true in development", "true", "development", true},
		{"garbage in production", "garbage", "production", false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			env := map[string]string{"MOCK_RESEED_ON_SEED_CHANGE": c.reseed, "APP_ENV": c.appEnv}
			if got := mockReseedFromEnv(func(k string) string { return env[k] }); got != c.want {
				t.Fatalf("mockReseedFromEnv = %v, want %v", got, c.want)
			}
		})
	}
}
