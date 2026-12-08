// Package publicid makes the text ids that rows show outside the backend.
package publicid

import (
	"crypto/rand"
	"math/big"
)

const base36 = "0123456789abcdefghijklmnopqrstuvwxyz"

// New returns prefix + "-" + 12 random base36 characters.
func New(prefix string) string {
	const n = 12
	buf := make([]byte, n)
	radix := big.NewInt(int64(len(base36)))
	for i := range buf {
		d, err := rand.Int(rand.Reader, radix)
		if err != nil {
			panic("crypto/rand: " + err.Error())
		}
		buf[i] = base36[d.Int64()]
	}
	return prefix + "-" + string(buf)
}
