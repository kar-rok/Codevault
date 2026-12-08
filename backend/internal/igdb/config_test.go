package igdb

import (
	"strings"
	"testing"
)

func TestBackfillConfigFromEnv(t *testing.T) {
	full := map[string]string{
		"TWITCH_CLIENT_ID":     "mock-twitch-id",
		"TWITCH_CLIENT_SECRET": "mock-twitch-secret",
		"R2_ENDPOINT":          "http://mock-r2.invalid",
		"R2_ACCESS_KEY_ID":     "mock-r2-key",
		"R2_SECRET_ACCESS_KEY": "mock-r2-secret",
		"R2_BUCKET":            "mock-bucket",
	}
	without := func(keys ...string) func(string) string {
		return func(k string) string {
			for _, drop := range keys {
				if k == drop {
					return ""
				}
			}
			return full[k]
		}
	}

	cfg, ok, reason := ConfigFromEnv(without())
	want := Config{
		TwitchClientID: "mock-twitch-id", TwitchClientSecret: "mock-twitch-secret",
		R2: R2Config{Endpoint: "http://mock-r2.invalid", AccessKeyID: "mock-r2-key", SecretAccessKey: "mock-r2-secret", Bucket: "mock-bucket"},
	}
	if !ok || reason != "" || cfg != want {
		t.Errorf("all set: %+v, %v, %q", cfg, ok, reason)
	}

	cases := []struct {
		drop []string
		want string
	}{
		{[]string{"TWITCH_CLIENT_ID"}, "twitch keys missing"},
		{[]string{"TWITCH_CLIENT_SECRET"}, "twitch keys missing"},
		{[]string{"R2_ENDPOINT"}, "r2 keys missing"},
		{[]string{"R2_ACCESS_KEY_ID"}, "r2 keys missing"},
		{[]string{"R2_SECRET_ACCESS_KEY"}, "r2 keys missing"},
		{[]string{"R2_BUCKET"}, "r2 keys missing"},
		{[]string{"TWITCH_CLIENT_ID", "R2_BUCKET"}, "twitch and r2 keys missing"},
		{[]string{"TWITCH_CLIENT_ID", "TWITCH_CLIENT_SECRET", "R2_ENDPOINT", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"}, "twitch and r2 keys missing"},
	}
	for _, c := range cases {
		_, ok, reason := ConfigFromEnv(without(c.drop...))
		if ok || reason != c.want {
			t.Errorf("without %v: ok %v, reason %q; want %q", c.drop, ok, reason, c.want)
		}
		for _, v := range full {
			if strings.Contains(reason, v) {
				t.Errorf("reason %q contains a value", reason)
			}
		}
	}
}
