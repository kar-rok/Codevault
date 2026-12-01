package catalog

import (
	"context"
	"errors"
	"log"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	catalogv1 "github.com/Trol/Codevault/backend/gen/codevault/catalog/v1"
	"github.com/Trol/Codevault/backend/internal/db"
)

// landingOrder is the fixed display order of landing rows.
var landingOrder = []string{"recommended", "top-games", "best-selling-gift-cards", "upcoming"}

// Service implements catalogv1.CatalogServiceServer over sqlc queries.
type Service struct {
	catalogv1.UnimplementedCatalogServiceServer
	q   *db.Queries
	now func() time.Time
}

// NewService returns a catalog service. now is injectable for tests.
func NewService(q *db.Queries, now func() time.Time) *Service {
	return &Service{q: q, now: now}
}

// GetLanding returns curated rows in landingOrder and brands by title.
func (s *Service) GetLanding(ctx context.Context, req *catalogv1.GetLandingRequest) (*catalogv1.GetLandingResponse, error) {
	pricer, err := s.pricer(ctx, req.GetViewerCountry())
	if err != nil {
		return nil, err
	}
	items, err := s.q.ListCollectionProducts(ctx)
	if err != nil {
		return nil, internal(err)
	}
	rows := make(map[string]*catalogv1.LandingRow, len(landingOrder))
	for _, it := range items {
		row, ok := rows[it.CollectionKey]
		if !ok {
			row = &catalogv1.LandingRow{Key: it.CollectionKey, Title: it.CollectionTitle}
			rows[it.CollectionKey] = row
		}
		row.Products = append(row.Products, pricer.product(productFields{
			it.ID, it.SlugID, it.Name, it.Type, it.Platform, it.ImageUrl, it.PriceCents, it.SupportedCountries, it.SellerID,
		}))
	}
	resp := &catalogv1.GetLandingResponse{}
	for _, key := range landingOrder {
		if row, ok := rows[key]; ok {
			resp.Rows = append(resp.Rows, row)
		}
	}
	brands, err := s.q.ListBrands(ctx)
	if err != nil {
		return nil, internal(err)
	}
	for _, b := range brands {
		resp.Brands = append(resp.Brands, &catalogv1.Brand{Slug: b.Slug, Title: b.Title, ImageUrl: b.ImageUrl})
	}
	return resp, nil
}

// ListCategoryProducts returns a category's products ordered by name.
func (s *Service) ListCategoryProducts(ctx context.Context, req *catalogv1.ListCategoryProductsRequest) (*catalogv1.ListCategoryProductsResponse, error) {
	cat, err := s.q.GetCategoryBySlug(ctx, req.GetSlug())
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, status.Error(codes.NotFound, "category not found")
	}
	if err != nil {
		return nil, internal(err)
	}
	pricer, err := s.pricer(ctx, req.GetViewerCountry())
	if err != nil {
		return nil, err
	}
	items, err := s.q.ListCategoryProducts(ctx, cat.ID)
	if err != nil {
		return nil, internal(err)
	}
	resp := &catalogv1.ListCategoryProductsResponse{
		Category: &catalogv1.Category{Slug: cat.Slug, Title: cat.Title},
	}
	for _, it := range items {
		resp.Products = append(resp.Products, pricer.product(productFields{
			it.ID, it.SlugID, it.Name, it.Type, it.Platform, it.ImageUrl, it.PriceCents, it.SupportedCountries, it.SellerID,
		}))
	}
	return resp, nil
}

// pricer holds per-request lookups shared by every product in a response.
type pricer struct {
	sales   []Sale
	regions []Region
	country string
}

func (s *Service) pricer(ctx context.Context, country string) (*pricer, error) {
	saleRows, err := s.q.ListActiveGlobalSales(ctx, pgtype.Timestamptz{Time: s.now(), Valid: true})
	if err != nil {
		return nil, internal(err)
	}
	regionRows, err := s.q.ListRegions(ctx)
	if err != nil {
		return nil, internal(err)
	}
	p := &pricer{country: country}
	for _, r := range saleRows {
		sale := Sale{Kind: Percent, Value: r.DiscountValue, ProductIDs: r.ProductIds}
		if r.DiscountKind == db.DiscountKindAmountOff {
			sale.Kind = AmountOff
		}
		if r.SellerID.Valid {
			id := r.SellerID.UUID
			sale.SellerID = &id
		}
		p.sales = append(p.sales, sale)
	}
	for _, r := range regionRows {
		p.regions = append(p.regions, Region{Name: r.Name, Countries: r.Countries})
	}
	return p, nil
}

// productFields is the product column set shared by the listing queries.
type productFields struct {
	id        uuid.UUID
	slugID    string
	name      string
	typ       db.ProductType
	platform  db.Platform
	imageURL  pgtype.Text
	price     int32
	countries []string
	sellerID  uuid.UUID
}

func (p *pricer) product(f productFields) *catalogv1.Product {
	price := BestPrice(f.id, f.sellerID, f.price, p.sales)
	return &catalogv1.Product{
		SlugId:          f.slugID,
		Name:            f.name,
		Type:            productTypes[f.typ],
		Platform:        platforms[f.platform],
		ImageUrl:        f.imageURL.String,
		OriginalCents:   price.OriginalCents,
		FinalCents:      price.FinalCents,
		DiscountPercent: price.DiscountPercent,
		RegionLabel:     RegionLabel(f.countries, p.regions),
		Compatible:      Compatible(f.countries, p.country),
	}
}

var productTypes = map[db.ProductType]catalogv1.ProductType{
	db.ProductTypeDigitalKey:  catalogv1.ProductType_PRODUCT_TYPE_DIGITAL_KEY,
	db.ProductTypeDirectTopUp: catalogv1.ProductType_PRODUCT_TYPE_DIRECT_TOP_UP,
}

var platforms = map[db.Platform]catalogv1.Platform{
	db.PlatformSteam:    catalogv1.Platform_PLATFORM_STEAM,
	db.PlatformPsn:      catalogv1.Platform_PLATFORM_PSN,
	db.PlatformXbox:     catalogv1.Platform_PLATFORM_XBOX,
	db.PlatformNintendo: catalogv1.Platform_PLATFORM_NINTENDO,
	db.PlatformEa:       catalogv1.Platform_PLATFORM_EA,
	db.PlatformUbisoft:  catalogv1.Platform_PLATFORM_UBISOFT,
	db.PlatformOther:    catalogv1.Platform_PLATFORM_OTHER,
}

// internal hides database details from clients.
func internal(err error) error {
	log.Printf("catalog: %v", err)
	return status.Error(codes.Internal, "catalog unavailable")
}
