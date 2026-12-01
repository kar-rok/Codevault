package catalog

import (
	"fmt"
	"slices"
)

// Region is a named set of country codes.
type Region struct {
	Name      string
	Countries []string
}

// RegionLabel is "GLOBAL" for no restriction, a region name when the list
// matches one exactly (order-insensitive), else a country count.
func RegionLabel(countries []string, regions []Region) string {
	if len(countries) == 0 {
		return "GLOBAL"
	}
	sorted := slices.Sorted(slices.Values(countries))
	for _, r := range regions {
		if slices.Equal(sorted, slices.Sorted(slices.Values(r.Countries))) {
			return r.Name
		}
	}
	if len(countries) == 1 {
		return "1 country"
	}
	return fmt.Sprintf("%d countries", len(countries))
}

// Compatible reports whether a viewer in country can redeem the product.
func Compatible(countries []string, country string) bool {
	return len(countries) == 0 || slices.Contains(countries, country)
}
