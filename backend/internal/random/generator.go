package random

import "math/rand/v2"

// Generator returns a number in the inclusive range [min, max].
type Generator func(min, max int32) int32

// Uniform picks a uniformly distributed number in [min, max].
func Uniform(min, max int32) int32 {
	return min + rand.Int32N(max-min+1)
}
