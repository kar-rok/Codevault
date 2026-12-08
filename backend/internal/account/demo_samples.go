package account

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/Trol/Codevault/backend/internal/orders"
)

// DemoSampleSlugs are the products a new demo user has already bought, one
// order each; the first one's key is revealed.
var DemoSampleSlugs = []string{
	"elden-ring-pc-steam-key-global",
	"minecraft-key-europe",
	"steam-gift-card-10-eur-pc-steam-key-global",
}

// provisionSamples gives a demo user real sample orders from free stock,
// skipping a product that has none.
func provisionSamples(ctx context.Context, tx pgx.Tx, userID, email string) error {
	revealed := false
	for _, slug := range DemoSampleSlugs {
		issued, err := orders.IssueSampleOrder(ctx, tx, userID, email, slug, !revealed)
		if err != nil {
			return err
		}
		revealed = revealed || issued
	}
	return nil
}
