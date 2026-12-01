package random

import (
	"context"
	"testing"

	randomv1 "github.com/Trol/Codevault/backend/gen/codevault/random/v1"
)

func TestGetRandomNumberUsesGenerator(t *testing.T) {
	var gotMin, gotMax int32
	svc := NewService(func(min, max int32) int32 {
		gotMin, gotMax = min, max
		return 42
	})

	resp, err := svc.GetRandomNumber(context.Background(), &randomv1.GetRandomNumberRequest{Min: 1, Max: 100})
	if err != nil {
		t.Fatalf("GetRandomNumber: %v", err)
	}
	if resp.GetValue() != 42 {
		t.Errorf("value = %d, want 42", resp.GetValue())
	}
	if gotMin != 1 || gotMax != 100 {
		t.Errorf("generator got (%d, %d), want (1, 100)", gotMin, gotMax)
	}
}

func TestUniformInclusiveRange(t *testing.T) {
	seen := map[int32]bool{}
	for range 1000 {
		v := Uniform(1, 3)
		if v < 1 || v > 3 {
			t.Fatalf("Uniform(1, 3) = %d, out of range", v)
		}
		seen[v] = true
	}
	for _, want := range []int32{1, 2, 3} {
		if !seen[want] {
			t.Errorf("Uniform(1, 3) never returned %d", want)
		}
	}
}

func TestUniformMinEqualsMax(t *testing.T) {
	if v := Uniform(7, 7); v != 7 {
		t.Errorf("Uniform(7, 7) = %d, want 7", v)
	}
}
