package catalog

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/Trol/Codevault/backend/internal/db"
)

// CategoryPage is a category with its products, read together.
type CategoryPage struct {
	Category db.GetCategoryBySlugRow
	Products []db.ListCategoryProductsRow
}

// ProductPage is a product with its offers and their vendors' stats.
type ProductPage struct {
	Product db.GetProductBySlugRow
	Offers  []db.ListProductOffersRow
	// Free is the free key count per offer id.
	Free map[uuid.UUID]int32
}

// Store is the catalog data the service reads. Implementations return raw
// rows; pricing stays in the service so it is computed per request.
type Store interface {
	LandingItems(ctx context.Context) ([]db.ListCollectionProductsRow, error)
	Brands(ctx context.Context) ([]db.ListBrandsRow, error)
	// CategoryPage returns pgx.ErrNoRows when the category does not exist.
	CategoryPage(ctx context.Context, slug string) (CategoryPage, error)
	// AllProducts returns every product with offers, ordered by name.
	AllProducts(ctx context.Context) ([]db.ListAllProductsRow, error)
	// Sales returns global sales not ended at now, including future ones.
	Sales(ctx context.Context, now time.Time) ([]db.ListUpcomingGlobalSalesRow, error)
	Regions(ctx context.Context) ([]db.ListRegionsRow, error)
	// ProductPage returns pgx.ErrNoRows when the product does not exist.
	ProductPage(ctx context.Context, slug string) (ProductPage, error)
}

type pgStore struct {
	q   *db.Queries
	now func() time.Time
}

// NewPGStore reads the catalog straight from Postgres. now decides which
// holds count as expired when stock is counted.
func NewPGStore(q *db.Queries, now func() time.Time) Store { return pgStore{q, now} }

func (s pgStore) LandingItems(ctx context.Context) ([]db.ListCollectionProductsRow, error) {
	return s.q.ListCollectionProducts(ctx)
}

// brandSlugs are the categories shown as eGift brand tiles on the landing page.
var brandSlugs = []string{"steam-gift-cards", "psn", "xbox", "amazon", "apple", "spotify", "netflix", "nintendo"}

func (s pgStore) Brands(ctx context.Context) ([]db.ListBrandsRow, error) {
	return s.q.ListBrands(ctx, brandSlugs)
}

func (s pgStore) AllProducts(ctx context.Context) ([]db.ListAllProductsRow, error) {
	return s.q.ListAllProducts(ctx, timestamptz(s.now()))
}

func (s pgStore) CategoryPage(ctx context.Context, slug string) (CategoryPage, error) {
	cat, err := s.q.GetCategoryBySlug(ctx, slug)
	if err != nil {
		return CategoryPage{}, err
	}
	products, err := s.q.ListCategoryProducts(ctx, cat.ID)
	if err != nil {
		return CategoryPage{}, err
	}
	return CategoryPage{Category: cat, Products: products}, nil
}

func (s pgStore) Sales(ctx context.Context, now time.Time) ([]db.ListUpcomingGlobalSalesRow, error) {
	return s.q.ListUpcomingGlobalSales(ctx, timestamptz(now))
}

func (s pgStore) Regions(ctx context.Context) ([]db.ListRegionsRow, error) {
	return s.q.ListRegions(ctx)
}

func (s pgStore) ProductPage(ctx context.Context, slug string) (ProductPage, error) {
	product, err := s.q.GetProductBySlug(ctx, slug)
	if err != nil {
		return ProductPage{}, err
	}
	offers, err := s.q.ListProductOffers(ctx, product.ID)
	if err != nil {
		return ProductPage{}, err
	}
	free, err := s.freeByOffer(ctx, product.ID)
	if err != nil {
		return ProductPage{}, err
	}
	return ProductPage{Product: product, Offers: offers, Free: free}, nil
}

func (s pgStore) freeByOffer(ctx context.Context, productID uuid.UUID) (map[uuid.UUID]int32, error) {
	rows, err := s.q.CountFreeStockByOffer(ctx, db.CountFreeStockByOfferParams{
		Now: timestamptz(s.now()), ProductIds: []uuid.UUID{productID},
	})
	if err != nil {
		return nil, err
	}
	free := make(map[uuid.UUID]int32, len(rows))
	for _, r := range rows {
		free[r.OfferID] = r.Free
	}
	return free, nil
}

func timestamptz(t time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: t, Valid: true}
}
