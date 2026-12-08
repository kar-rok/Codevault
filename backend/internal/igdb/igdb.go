// Package igdb looks games up on IGDB and stores their covers in the asset
// bucket; Backfill fills unchecked games in the database.
package igdb

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"
)

const (
	tokenURL = "https://id.twitch.tv/oauth2/token"
	gamesURL = "https://api.igdb.com/v4/games"
	// IGDB allows 4 requests a second per client.
	igdbRequestsPerSecond = 4
	gameFields            = "name,summary,first_release_date,cover.image_id,involved_companies.company.name,involved_companies.publisher,involved_companies.developer"
)

// Finder finds games by name. Token must succeed before FindGame.
type Finder interface {
	Token(ctx context.Context) error
	// FindGame returns nil, nil when nothing matches.
	FindGame(ctx context.Context, name string) (*Game, error)
}

// Game is the IGDB data a product takes.
type Game struct {
	CoverImageID string
	Summary      string
	FirstRelease time.Time
	Publisher    string
	Developers   []string
}

// Doer sends HTTP requests; tests replay recorded responses through it.
type Doer interface {
	Do(req *http.Request) (*http.Response, error)
}

// Client talks to Twitch (for the token) and IGDB.
type Client struct {
	http         Doer
	clientID     string
	clientSecret string
	token        string
	limiter      *rateLimiter
}

// NewClient returns a Client that keeps to IGDB's request rate.
func NewClient(doer Doer, clientID, clientSecret string) *Client {
	return newClient(doer, clientID, clientSecret, realClock{})
}

func newClient(doer Doer, clientID, clientSecret string, clk clock) *Client {
	return &Client{
		http: doer, clientID: clientID, clientSecret: clientSecret,
		limiter: newRateLimiter(clk, igdbRequestsPerSecond, time.Second),
	}
}

// Token gets an app access token with the client credentials grant. The
// secret goes in the form body: a URL would end up in transport errors.
func (c *Client) Token(ctx context.Context) error {
	form := url.Values{
		"client_id":     {c.clientID},
		"client_secret": {c.clientSecret},
		"grant_type":    {"client_credentials"},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, tokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return fmt.Errorf("twitch token: %w", err)
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	var out struct {
		AccessToken string `json:"access_token"`
	}
	if err := c.doJSON(req, &out); err != nil {
		return fmt.Errorf("twitch token: %w", err)
	}
	if out.AccessToken == "" {
		return fmt.Errorf("twitch token: empty access token")
	}
	c.token = out.AccessToken
	return nil
}

type igdbGame struct {
	Name             string `json:"name"`
	Summary          string `json:"summary"`
	FirstReleaseDate int64  `json:"first_release_date"`
	Cover            *struct {
		ImageID string `json:"image_id"`
	} `json:"cover"`
	InvolvedCompanies []struct {
		Company struct {
			Name string `json:"name"`
		} `json:"company"`
		Developer bool `json:"developer"`
		Publisher bool `json:"publisher"`
	} `json:"involved_companies"`
}

// FindGame returns nil, nil when nothing matches.
func (c *Client) FindGame(ctx context.Context, name string) (*Game, error) {
	if err := c.limiter.Wait(ctx); err != nil {
		return nil, err
	}
	query := fmt.Sprintf("search %s; fields %s; limit 10;", igdbString(name), gameFields)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, gamesURL, strings.NewReader(query))
	if err != nil {
		return nil, fmt.Errorf("igdb search %q: %w", name, err)
	}
	req.Header.Set("Client-ID", c.clientID)
	req.Header.Set("Authorization", "Bearer "+c.token)
	req.Header.Set("Accept", "application/json")
	var games []igdbGame
	if err := c.doJSON(req, &games); err != nil {
		return nil, fmt.Errorf("igdb search %q: %w", name, err)
	}
	best := pickGame(games, name)
	if best == nil {
		return nil, nil
	}
	return toGame(best), nil
}

// igdbString quotes text for an IGDB (Apicalypse) query.
func igdbString(s string) string {
	return `"` + strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(s) + `"`
}

// pickGame prefers an exact (case-insensitive) name match, then the earliest
// release; games without a release date come last.
func pickGame(games []igdbGame, name string) *igdbGame {
	for i := range games {
		if strings.EqualFold(strings.TrimSpace(games[i].Name), strings.TrimSpace(name)) {
			return &games[i]
		}
	}
	if len(games) == 0 {
		return nil
	}
	sorted := slices.Clone(games)
	slices.SortStableFunc(sorted, func(a, b igdbGame) int {
		return compareRelease(a.FirstReleaseDate, b.FirstReleaseDate)
	})
	return &sorted[0]
}

func compareRelease(a, b int64) int {
	switch {
	case a == b:
		return 0
	case a == 0:
		return 1
	case b == 0:
		return -1
	case a < b:
		return -1
	default:
		return 1
	}
}

func toGame(g *igdbGame) *Game {
	game := &Game{Summary: g.Summary}
	if g.Cover != nil {
		game.CoverImageID = g.Cover.ImageID
	}
	if g.FirstReleaseDate != 0 {
		game.FirstRelease = time.Unix(g.FirstReleaseDate, 0).UTC()
	}
	for _, ic := range g.InvolvedCompanies {
		if ic.Publisher && game.Publisher == "" {
			game.Publisher = ic.Company.Name
		}
		if ic.Developer {
			game.Developers = append(game.Developers, ic.Company.Name)
		}
	}
	return game
}

// doJSON sends req and decodes a 2xx JSON body. Error bodies are not
// echoed: they may repeat what was sent.
func (c *Client) doJSON(req *http.Request, out any) error {
	resp, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		_, _ = io.Copy(io.Discard, resp.Body)
		return &StatusError{Code: resp.StatusCode}
	}
	return json.NewDecoder(resp.Body).Decode(out)
}

// StatusError is a non-2xx answer from Twitch, IGDB or the image CDN.
type StatusError struct{ Code int }

func (e *StatusError) Error() string { return fmt.Sprintf("status %d", e.Code) }

// clock lets tests run the rate limiter without waiting.
type clock interface {
	Now() time.Time
	Sleep(ctx context.Context, d time.Duration) error
}

type realClock struct{}

func (realClock) Now() time.Time { return time.Now() }

func (realClock) Sleep(ctx context.Context, d time.Duration) error {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-t.C:
		return nil
	}
}

// rateLimiter allows at most limit calls in any window (sliding log).
type rateLimiter struct {
	clock  clock
	limit  int
	window time.Duration
	recent []time.Time
}

func newRateLimiter(clk clock, limit int, window time.Duration) *rateLimiter {
	return &rateLimiter{clock: clk, limit: limit, window: window}
}

// Wait blocks until one more call fits in the window. Not safe for concurrent use.
func (l *rateLimiter) Wait(ctx context.Context) error {
	if len(l.recent) == l.limit {
		if wait := l.recent[0].Add(l.window).Sub(l.clock.Now()); wait > 0 {
			if err := l.clock.Sleep(ctx, wait); err != nil {
				return err
			}
		}
		l.recent = l.recent[1:]
	}
	l.recent = append(l.recent, l.clock.Now())
	return nil
}
