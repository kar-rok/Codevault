package igdb

import (
	"context"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// replayDoer answers like Twitch and IGDB, from recordings in testdata/.
type replayDoer struct {
	t        *testing.T
	mu       sync.Mutex
	requests []*http.Request
	bodies   []string
}

var searchPattern = regexp.MustCompile(`^search "((?:[^"\\]|\\.)*)";`)

func (d *replayDoer) Do(req *http.Request) (*http.Response, error) {
	d.t.Helper()
	body := ""
	if req.Body != nil {
		b, _ := io.ReadAll(req.Body)
		body = string(b)
	}
	d.mu.Lock()
	d.requests = append(d.requests, req)
	d.bodies = append(d.bodies, body)
	d.mu.Unlock()

	switch req.URL.Host {
	case "id.twitch.tv":
		return respond(http.StatusOK, `{"access_token":"replay-token","expires_in":5000000,"token_type":"bearer"}`), nil
	case "api.igdb.com":
		m := searchPattern.FindStringSubmatch(body)
		if m == nil {
			d.t.Fatalf("no search in body %q", body)
		}
		name := strings.NewReplacer(`\"`, `"`, `\\`, `\`).Replace(m[1])
		data, err := os.ReadFile(filepath.Join("testdata", "games-"+fileSlug(name)+".json"))
		if err != nil {
			d.t.Fatalf("no recording for %q: %v", name, err)
		}
		return respond(http.StatusOK, string(data)), nil
	case "images.igdb.com":
		data, err := os.ReadFile(filepath.Join("testdata", "cover.webp"))
		if err != nil {
			d.t.Fatal(err)
		}
		return respond(http.StatusOK, string(data)), nil
	}
	d.t.Fatalf("unexpected request to %s", req.URL)
	return nil, nil
}

func respond(status int, body string) *http.Response {
	return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body)), Header: http.Header{}}
}

func fileSlug(name string) string {
	return strings.Trim(regexp.MustCompile(`[^a-z0-9]+`).ReplaceAllString(strings.ToLower(name), "-"), "-")
}

// fakeClock advances only when slept on.
type fakeClock struct{ now time.Time }

func (c *fakeClock) Now() time.Time { return c.now }
func (c *fakeClock) Sleep(_ context.Context, d time.Duration) error {
	c.now = c.now.Add(d)
	return nil
}

func newReplayIGDB(t *testing.T) (*Client, *replayDoer) {
	t.Helper()
	doer := &replayDoer{t: t}
	client := newClient(doer, "mock-client-id", "mock-client-secret", &fakeClock{now: time.Unix(0, 0)})
	if err := client.Token(context.Background()); err != nil {
		t.Fatal(err)
	}
	return client, doer
}

func TestFindGamePrefersExactName(t *testing.T) {
	client, doer := newReplayIGDB(t)
	game, err := client.FindGame(context.Background(), "ELDEN RING")
	if err != nil {
		t.Fatal(err)
	}
	if game == nil {
		t.Fatal("no game")
	}
	want := Game{
		CoverImageID: "comockelden",
		Summary:      "A mock summary: the Lands Between, \"quoted\" and it's fine.\nSecond line.",
		FirstRelease: time.Unix(1645747200, 0).UTC(),
		Publisher:    "Mock Publishing",
		Developers:   []string{"Mock Soft", "Mock Port Studio"},
	}
	if game.CoverImageID != want.CoverImageID || game.Summary != want.Summary || !game.FirstRelease.Equal(want.FirstRelease) ||
		game.Publisher != want.Publisher || !slices.Equal(game.Developers, want.Developers) {
		t.Errorf("game = %+v, want %+v", *game, want)
	}

	req := doer.requests[len(doer.requests)-1]
	if req.Header.Get("Client-ID") != "mock-client-id" || req.Header.Get("Authorization") != "Bearer replay-token" {
		t.Errorf("headers = %v", req.Header)
	}
	if req.Method != http.MethodPost || req.URL.String() != "https://api.igdb.com/v4/games" {
		t.Errorf("request = %s %s", req.Method, req.URL)
	}
	body := doer.bodies[len(doer.bodies)-1]
	wantBody := `search "ELDEN RING"; fields name,summary,first_release_date,cover.image_id,involved_companies.company.name,involved_companies.publisher,involved_companies.developer; limit 10;`
	if body != wantBody {
		t.Errorf("body = %s", body)
	}
}

func TestFindGameFallsBackToEarliestRelease(t *testing.T) {
	client, _ := newReplayIGDB(t)
	game, err := client.FindGame(context.Background(), "The Witcher 3")
	if err != nil {
		t.Fatal(err)
	}
	if game == nil || game.CoverImageID != "comockw3" {
		t.Fatalf("game = %+v, want the earliest edition", game)
	}
}

func TestFindGameWithoutMatch(t *testing.T) {
	client, _ := newReplayIGDB(t)
	game, err := client.FindGame(context.Background(), "Mock Unknown Game")
	if err != nil || game != nil {
		t.Fatalf("game, err = %+v, %v; want nil, nil", game, err)
	}
}

func TestFindGameEscapesTheSearchText(t *testing.T) {
	var body string
	doer := doerFunc(func(req *http.Request) (*http.Response, error) {
		b, _ := io.ReadAll(req.Body)
		body = string(b)
		return respond(http.StatusOK, "[]"), nil
	})
	client := newClient(doer, "id", "secret", &fakeClock{})
	client.token = "t"
	if _, err := client.FindGame(context.Background(), `Say "hi"; \ fields *;`); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(body, `search "Say \"hi\"; \\ fields *;"; fields name,`) {
		t.Errorf("body = %s", body)
	}
}

func TestTokenSendsSecretsInTheBodyOnly(t *testing.T) {
	_, doer := newReplayIGDB(t)
	req := doer.requests[0]
	if req.URL.String() != "https://id.twitch.tv/oauth2/token" || req.Method != http.MethodPost {
		t.Errorf("token request = %s %s", req.Method, req.URL)
	}
	if strings.Contains(req.URL.String(), "secret") {
		t.Error("secret in the token URL would leak through transport errors")
	}
	if !strings.Contains(doer.bodies[0], "client_secret=mock-client-secret") || !strings.Contains(doer.bodies[0], "grant_type=client_credentials") {
		t.Errorf("token body = %s", doer.bodies[0])
	}
}

func TestErrorsNeverContainTheSecret(t *testing.T) {
	doer := doerFunc(func(*http.Request) (*http.Response, error) {
		return respond(http.StatusBadRequest, `{"message":"invalid client secret mock-client-secret"}`), nil
	})
	client := newClient(doer, "id", "mock-client-secret", &fakeClock{})
	err := client.Token(context.Background())
	if err == nil {
		t.Fatal("want error")
	}
	if strings.Contains(err.Error(), "mock-client-secret") {
		t.Errorf("error leaks the secret: %v", err)
	}
}

func TestRateLimiterAllowsFourCallsPerSecond(t *testing.T) {
	clock := &fakeClock{now: time.Unix(1000, 0)}
	limiter := newRateLimiter(clock, 4, time.Second)
	var calls []time.Time
	for range 20 {
		if err := limiter.Wait(context.Background()); err != nil {
			t.Fatal(err)
		}
		calls = append(calls, clock.Now())
		clock.now = clock.now.Add(10 * time.Millisecond)
	}
	for i := 4; i < len(calls); i++ {
		if gap := calls[i].Sub(calls[i-4]); gap < time.Second {
			t.Fatalf("calls %d and %d are %v apart: 5 calls in one second", i-4, i, gap)
		}
	}
	if total := calls[len(calls)-1].Sub(calls[0]); total > 5*time.Second {
		t.Errorf("limiter too slow: 20 calls took %v", total)
	}
}

func TestFetchCoverRefusesNonWebP(t *testing.T) {
	doer := doerFunc(func(*http.Request) (*http.Response, error) {
		return respond(http.StatusOK, "<svg xmlns='http://www.w3.org/2000/svg'/>"), nil
	})
	if _, err := FetchCover(context.Background(), doer, "comock"); err == nil {
		t.Error("want error for a cover that is not WebP")
	}
}

func TestFetchCoverRefusesOddImageIDs(t *testing.T) {
	doer := doerFunc(func(*http.Request) (*http.Response, error) {
		t.Fatal("no request expected")
		return nil, nil
	})
	for _, id := range []string{"", "../x", "a/b", "co?x=1"} {
		if _, err := FetchCover(context.Background(), doer, id); err == nil {
			t.Errorf("image id %q accepted", id)
		}
	}
}

type doerFunc func(*http.Request) (*http.Response, error)

func (f doerFunc) Do(r *http.Request) (*http.Response, error) { return f(r) }
