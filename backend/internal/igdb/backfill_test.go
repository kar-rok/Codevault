package igdb

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/url"
	"strings"
	"testing"
)

func TestErrorClassNeverEchoesTheError(t *testing.T) {
	const secret = "mock-secret-in-body"
	cases := []struct {
		err  error
		want string
	}{
		{fmt.Errorf("igdb search: %w", &StatusError{Code: 503}), "status 503"},
		{&url.Error{Op: "Post", URL: "https://id.twitch.tv/oauth2/token?" + secret, Err: &net.OpError{Op: "dial", Err: errors.New(secret)}}, "network"},
		{fmt.Errorf("x %s: %w", secret, context.DeadlineExceeded), "timeout"},
		{fmt.Errorf("x %s: %w", secret, context.Canceled), "canceled"},
		{fmt.Errorf("cover: %s: %w", secret, ErrUnusableCover), "unusable cover"},
		{errors.New("s3: " + secret), "failed"},
	}
	for _, c := range cases {
		got := errorClass(c.err)
		if got != c.want || strings.Contains(got, secret) {
			t.Errorf("errorClass(%v) = %q, want %q", c.err, got, c.want)
		}
		if stop := stopAt("mock-slug", "upload", c.err); strings.Contains(stop.Error(), secret) {
			t.Errorf("stop error leaks: %v", stop)
		}
	}
}

func TestIsGoneOnlyForCoversARetryWontFix(t *testing.T) {
	for code, want := range map[int]bool{404: true, 403: true, 408: false, 429: false, 500: false, 503: false} {
		if got := isGone(&StatusError{Code: code}); got != want {
			t.Errorf("isGone(status %d) = %v, want %v", code, got, want)
		}
	}
	if !isGone(ErrUnusableCover) || isGone(errors.New("network")) {
		t.Error("isGone misreads unusable or network errors")
	}
}
