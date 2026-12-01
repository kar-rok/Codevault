package catalog

import "testing"

func TestRegionLabel(t *testing.T) {
	regions := []Region{{Name: "Europe", Countries: []string{"DE", "FR", "LT"}}}
	tests := []struct {
		name      string
		countries []string
		want      string
	}{
		{"empty is global", nil, "GLOBAL"},
		{"region in other order", []string{"LT", "DE", "FR"}, "Europe"},
		{"subset is a count", []string{"DE", "FR"}, "2 countries"},
		{"other list", []string{"US", "CA", "MX"}, "3 countries"},
		{"single", []string{"US"}, "1 country"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := RegionLabel(tt.countries, regions); got != tt.want {
				t.Errorf("RegionLabel() = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestCompatible(t *testing.T) {
	tests := []struct {
		countries []string
		viewer    string
		want      bool
	}{
		{nil, "LT", true},
		{[]string{"DE"}, "LT", false},
		{[]string{"DE", "LT"}, "LT", true},
	}
	for _, tt := range tests {
		if got := Compatible(tt.countries, tt.viewer); got != tt.want {
			t.Errorf("Compatible(%v, %q) = %v, want %v", tt.countries, tt.viewer, got, tt.want)
		}
	}
}
