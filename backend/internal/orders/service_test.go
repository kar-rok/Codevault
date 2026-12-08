package orders

import (
	"testing"
	"time"
)

func TestOrderToProtoPaymentFacts(t *testing.T) {
	paid := time.Date(2026, 12, 8, 10, 30, 0, 0, time.UTC)
	got := orderToProto(OrderView{
		ID: "o-abcdefghijkl", Status: statusDeclined, DeclineReason: reasonBankDeclined, PaidAt: &paid,
		Items: []ItemView{{ProductSlug: "a", ProductName: "A", Vendor: "V", Qty: 1, UnitCents: 100, ImageKey: "covers/a.webp"}},
	})
	if !got.GetPaidAt().AsTime().Equal(paid) {
		t.Errorf("paid_at %v, want %v", got.GetPaidAt(), paid)
	}
	if got.GetDeclineReason() != "bank_declined" {
		t.Errorf("decline_reason %q", got.GetDeclineReason())
	}
	if key := got.GetItems()[0].GetImageKey(); key != "covers/a.webp" {
		t.Errorf("image_key %q", key)
	}

	bare := orderToProto(OrderView{ID: "o-abcdefghijkl", Items: []ItemView{{ProductSlug: "a"}}})
	if bare.GetPaidAt() != nil || bare.GetDeclineReason() != "" || bare.GetItems()[0].GetImageKey() != "" {
		t.Errorf("unset facts leaked: paid_at %v, reason %q, image %q",
			bare.GetPaidAt(), bare.GetDeclineReason(), bare.GetItems()[0].GetImageKey())
	}
}
