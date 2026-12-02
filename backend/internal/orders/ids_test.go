package orders

import (
	"regexp"
	"testing"
)

func TestNewPublicID(t *testing.T) {
	re := regexp.MustCompile(`^h-[0-9a-z]{12}$`)
	seen := map[string]bool{}
	for range 100 {
		id := newPublicID("h")
		if !re.MatchString(id) {
			t.Fatalf("id %q", id)
		}
		if seen[id] {
			t.Fatalf("duplicate %q", id)
		}
		seen[id] = true
	}
}
