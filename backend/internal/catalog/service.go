package catalog

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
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

// Service implements catalogv1.CatalogServiceServer over a Store.
type Service struct {
	catalogv1.UnimplementedCatalogServiceServer
	store Store
	now   func() time.Time
}

// NewService returns a catalog service. now is injectable for tests.
func NewService(store Store, now func() time.Time) *Service {
	return &Service{store: store, now: now}
}

// GetLanding returns curated rows in landingOrder and brands by title.
func (s *Service) GetLanding(ctx context.Context, req *catalogv1.GetLandingRequest) (*catalogv1.GetLandingResponse, error) {
	pricer, err := s.pricer(ctx, req.GetViewerCountry())
	if err != nil {
		return nil, err
	}
	items, err := s.store.LandingItems(ctx)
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
			it.ID, it.Slug, it.Name, it.Type, it.Platform, it.ImageKey, it.SupportedCountries, it.OfferVendorIds, it.OfferPrices,
		}))
	}
	resp := &catalogv1.GetLandingResponse{}
	for _, key := range landingOrder {
		if row, ok := rows[key]; ok {
			resp.Rows = append(resp.Rows, row)
		}
	}
	brands, err := s.store.Brands(ctx)
	if err != nil {
		return nil, internal(err)
	}
	for _, b := range brands {
		resp.Brands = append(resp.Brands, &catalogv1.Brand{Slug: b.Slug, Title: b.Title, ImageKey: b.ImageKey})
	}
	return resp, nil
}

// ListCategoryProducts returns a category's products ordered by name.
func (s *Service) ListCategoryProducts(ctx context.Context, req *catalogv1.ListCategoryProductsRequest) (*catalogv1.ListCategoryProductsResponse, error) {
	page, err := s.store.CategoryPage(ctx, req.GetSlug())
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
	resp := &catalogv1.ListCategoryProductsResponse{
		Category: &catalogv1.Category{Slug: page.Category.Slug, Title: page.Category.Title},
	}
	for _, it := range page.Products {
		resp.Products = append(resp.Products, pricer.product(productFields{
			it.ID, it.Slug, it.Name, it.Type, it.Platform, it.ImageKey, it.SupportedCountries, it.OfferVendorIds, it.OfferPrices,
		}))
	}
	return resp, nil
}

// ListProducts returns every offered product, priced for this request.
func (s *Service) ListProducts(ctx context.Context, req *catalogv1.ListProductsRequest) (*catalogv1.ListProductsResponse, error) {
	rows, err := s.store.AllProducts(ctx)
	if err != nil {
		return nil, internal(err)
	}
	pricer, err := s.pricer(ctx, req.GetViewerCountry())
	if err != nil {
		return nil, err
	}
	resp := &catalogv1.ListProductsResponse{}
	for _, it := range rows {
		if !it.InStock {
			continue
		}
		p := pricer.product(productFields{
			it.ID, it.Slug, it.Name, it.Type, it.Platform, it.ImageKey, it.SupportedCountries, it.OfferVendorIds, it.OfferPrices,
		})
		p.Keywords = it.Keywords
		p.InStock = true
		resp.Products = append(resp.Products, p)
	}
	return resp, nil
}

// GetProduct returns a product page with offers ranked for this request.
func (s *Service) GetProduct(ctx context.Context, req *catalogv1.GetProductRequest) (*catalogv1.GetProductResponse, error) {
	page, err := s.store.ProductPage(ctx, req.GetSlug())
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, status.Error(codes.NotFound, "product not found")
	}
	if err != nil {
		return nil, internal(err)
	}
	pricer, err := s.pricer(ctx, req.GetViewerCountry())
	if err != nil {
		return nil, err
	}
	p := page.Product
	inputs := make([]OfferInput, 0, len(page.Offers))
	vendorIDs := make([]uuid.UUID, 0, len(page.Offers))
	prices := make([]int32, 0, len(page.Offers))
	stock := make(map[uuid.UUID]int32, len(page.Offers))
	inStock := false
	for _, o := range page.Offers {
		inputs = append(inputs, OfferInput{
			VendorID: o.VendorID, VendorName: o.VendorName, Rating: o.VendorRating, Verified: o.Verified,
			Refunds: o.RefundCount, Purchases: o.PurchaseCount, PriceCents: o.PriceCents,
		})
		vendorIDs = append(vendorIDs, o.VendorID)
		stock[o.VendorID] = page.Free[o.OfferID]
		inStock = inStock || page.Free[o.OfferID] > 0
		prices = append(prices, o.PriceCents)
	}
	card := pricer.product(productFields{
		p.ID, p.Slug, p.Name, p.Type, p.Platform, p.ImageKey, p.SupportedCountries, vendorIDs, prices,
	})
	card.InStock = inStock
	detail := &catalogv1.ProductDetail{
		Card:               card,
		Description:        p.Description,
		Languages:          p.Languages,
		Publisher:          p.Publisher.String,
		Developers:         p.Developers,
		SupportedCountries: p.SupportedCountries,
	}
	if p.ReleaseDate.Valid {
		detail.ReleaseDate = p.ReleaseDate.Time.Format(time.DateOnly)
	}
	if len(p.MinSpecs) > 0 {
		var specs struct{ OS, CPU, GPU, RAM, Storage string }
		if err := json.Unmarshal(p.MinSpecs, &specs); err != nil {
			return nil, internal(fmt.Errorf("min_specs of %s: %w", p.Slug, err))
		}
		detail.MinSpecs = &catalogv1.MinSpecs{Os: specs.OS, Cpu: specs.CPU, Gpu: specs.GPU, Ram: specs.RAM, Storage: specs.Storage}
	}
	rec, others := RankOffers(p.ID, inputs, pricer.sales)
	return &catalogv1.GetProductResponse{Product: detail, Recommended: offers(rec, stock), Others: offers(others, stock)}, nil
}

func offers(in []RankedOffer, stock map[uuid.UUID]int32) []*catalogv1.Offer {
	out := make([]*catalogv1.Offer, 0, len(in))
	for _, o := range in {
		out = append(out, &catalogv1.Offer{
			VendorName: o.VendorName, VendorRating: o.Rating, VendorVerified: o.Verified,
			OriginalCents: o.Price.OriginalCents, FinalCents: o.Price.FinalCents, DiscountPercent: o.Price.DiscountPercent,
			InStock: stock[o.VendorID],
		})
	}
	return out
}

// pricer holds per-request lookups shared by every product in a response.
type pricer struct {
	sales   []Sale
	regions []Region
	country string
}

func (s *Service) pricer(ctx context.Context, country string) (*pricer, error) {
	now := s.now()
	saleRows, err := s.store.Sales(ctx, now)
	if err != nil {
		return nil, internal(err)
	}
	regionRows, err := s.store.Regions(ctx)
	if err != nil {
		return nil, internal(err)
	}
	p := &pricer{country: country}
	for _, r := range saleRows {
		if r.StartsAt.Time.After(now) || !r.EndsAt.Time.After(now) {
			continue
		}
		sale := Sale{Kind: Percent, Value: r.DiscountValue, ProductIDs: r.ProductIds}
		if r.DiscountKind == db.DiscountKindAmountOff {
			sale.Kind = AmountOff
		}
		if r.VendorID.Valid {
			id := r.VendorID.UUID
			sale.VendorID = &id
		}
		p.sales = append(p.sales, sale)
	}
	for _, r := range regionRows {
		p.regions = append(p.regions, Region{Name: r.Name, Countries: r.Countries})
	}
	return p, nil
}

// productFields is the product column set shared by the listing queries.
// Offer arrays are parallel: offerVendors[i] sells at offerPrices[i].
type productFields struct {
	id           uuid.UUID
	slug         string
	name         string
	typ          db.ProductType
	platform     db.Platform
	imageKey     pgtype.Text
	countries    []string
	offerVendors []uuid.UUID
	offerPrices  []int32
}

// product builds a card priced "from" its cheapest offer after sales.
func (p *pricer) product(f productFields) *catalogv1.Product {
	var price Price
	for i, vendor := range f.offerVendors {
		cand := BestPrice(f.id, vendor, f.offerPrices[i], p.sales)
		if i == 0 || cand.FinalCents < price.FinalCents ||
			(cand.FinalCents == price.FinalCents && cand.OriginalCents < price.OriginalCents) {
			price = cand
		}
	}
	return &catalogv1.Product{
		Slug:            f.slug,
		Name:            f.name,
		Type:            productTypes[f.typ],
		Platform:        platforms[f.platform],
		ImageKey:        f.imageKey.String,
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
