import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import type { OrderView, OwnedKey } from "@/lib/orders/backend";
import { expectNoAxeViolations } from "../../../test/axe";
import { OrderDetails } from "./OrderDetails";

const t = en.account;
const o = t.order;

const order = (over: Partial<OrderView> = {}): OrderView => ({
	id: "o-abcdefabcdef",
	status: "fulfilled",
	method: "bank-seb",
	email: "a@b.lt",
	subtotalCents: 2000,
	discountCents: 0,
	discountCode: "",
	feeCents: 110,
	totalCents: 2110,
	createdAt: "2026-12-02T10:00:00.000Z",
	paidAt: "2026-12-02T10:01:00.000Z",
	declineReason: null,
	paymentIntentId: "",
	items: [
		{
			slug: "hades",
			name: "Hades",
			vendor: "PixelVault",
			qty: 2,
			unitCents: 1000,
			imageKey: null,
		},
	],
	keys: [],
	...over,
});

const key = (over: Partial<OwnedKey>): OwnedKey => ({
	id: "k-aaaaaaaaaaaa",
	productName: "Hades",
	vendor: "PixelVault",
	unitCents: 1000,
	state: "unrevealed",
	code: "",
	refundCents: 980,
	refundTo: "wallet",
	refundOwed: false,
	imageKey: null,
	...over,
});

const show = (over: Partial<OrderView> = {}) =>
	render(<OrderDetails order={order(over)} lang="en" t={t} />);

const section = (name: string) => screen.getByRole("region", { name });

describe("OrderDetails", () => {
	it("heads the page with the order id, placed date and a breadcrumb", () => {
		show();
		expect(
			screen.getByRole("heading", { level: 1, name: "Order #o-abcdefabcdef" }),
		).toBeInTheDocument();
		expect(
			screen.getByText(o.placed.replace("{date}", "Dec 2, 2026, 10:00 AM UTC")),
		).toBeInTheDocument();
		const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
		expect(
			within(crumbs).getByRole("link", { name: t.nav.orders }),
		).toHaveAttribute("href", "/en/account/orders");
	});

	it("shows paid orders with method and payment date", () => {
		show();
		const pay = section(o.payment);
		expect(pay).toHaveTextContent(o.headline.paid);
		expect(pay).toHaveTextContent("SEB (test bank)");
		expect(pay).toHaveTextContent("Dec 2, 2026, 10:01 AM UTC");
	});

	it.each([
		["bank_declined", "declined"],
		["discount_used", "declined"],
		["superseded", "declined"],
		["out_of_stock", "paid_unfulfilled"],
		["discount_used", "paid_unfulfilled"],
	] as const)("explains the %s reason on a %s order", (reason, status) => {
		show({ status, declineReason: reason, paidAt: null });
		const pay = section(o.payment);
		expect(pay).toHaveTextContent(
			status === "declined" ? o.headline.failed : o.headline.refunded,
		);
		expect(pay).toHaveTextContent(o.reason[reason]);
	});

	it("falls back to a generic line without a stored reason", () => {
		show({ status: "declined", declineReason: null, paidAt: null });
		expect(section(o.payment)).toHaveTextContent(o.failedGeneric);
	});

	it("renders an old order without paid date or reason", () => {
		const { container } = show({
			status: "paid_unfulfilled",
			declineReason: null,
			paidAt: null,
		});
		expect(container).not.toHaveTextContent("Invalid Date");
		expect(screen.queryByText(o.paidAt)).toBeNull();
		expect(section(o.payment)).toHaveTextContent(o.refundedGeneric);
	});

	it("shows an unpaid order as payment incomplete", () => {
		show({ status: "incomplete", paidAt: null });
		const pay = section(o.payment);
		expect(pay).toHaveTextContent(o.headline.incomplete);
		expect(pay).toHaveTextContent(o.incompleteNote);
		expect(section(o.products)).toHaveTextContent(o.delivery.incomplete);
	});

	it("lists each key with its delivery status, keys link only when delivered", () => {
		show({
			keys: [
				key({ id: "k-1", state: "revealed", code: "SECRET-CODE-1" }),
				key({ id: "k-2", state: "refunded", refundCents: 980 }),
				key({
					id: "k-3",
					state: "refunded",
					refundTo: "card",
					refundCents: 1000,
					refundOwed: true,
				}),
				key({ id: "k-4", state: "refunded", refundCents: 0 }),
			],
		});
		const rows = within(section(o.products)).getAllByRole("listitem");
		expect(rows).toHaveLength(4);
		expect(rows[0]).toHaveTextContent(o.delivery.delivered);
		expect(
			within(rows[0]).getByRole("link", { name: o.viewInKeys }),
		).toHaveAttribute("href", "/en/account/keys");
		expect(rows[1]).toHaveTextContent(o.delivery.returned);
		expect(rows[1]).toHaveTextContent(o.refunded.replace("{amount}", "€9.80"));
		expect(rows[2]).toHaveTextContent(
			o.refundOwed.replace("{amount}", "€10.00"),
		);
		expect(rows[3]).toHaveTextContent(o.noRefund);
		for (const row of rows.slice(1)) {
			expect(within(row).queryByRole("link")).toBeNull();
		}
		expect(screen.queryByText(/SECRET-CODE-1/)).toBeNull();
		expect(rows[0]).toHaveTextContent(
			o.seller.replace("{vendor}", "PixelVault"),
		);
		expect(rows[0]).toHaveTextContent("€10.00");
	});

	it("shows one not-delivered row per item of a declined order", () => {
		show({
			status: "declined",
			paidAt: null,
			items: [
				{
					slug: "hades",
					name: "Hades",
					vendor: "PixelVault",
					qty: 1,
					unitCents: 1000,
					imageKey: null,
				},
				{
					slug: "celeste",
					name: "Celeste",
					vendor: "GameNest",
					qty: 2,
					unitCents: 500,
					imageKey: null,
				},
			],
		});
		const rows = within(section(o.products)).getAllByRole("listitem");
		expect(rows).toHaveLength(2);
		for (const row of rows) {
			expect(row).toHaveTextContent(o.delivery.not_delivered);
			expect(within(row).queryByRole("link")).toBeNull();
		}
		expect(rows[1]).toHaveTextContent(o.qty.replace("{qty}", "2"));
	});

	it("summarises the order, with a discount line only when one applied", () => {
		show();
		const summary = section(o.summary);
		expect(summary).toHaveTextContent("€20.00");
		expect(summary).toHaveTextContent("€1.10");
		expect(summary).toHaveTextContent("€21.10");
		expect(summary).not.toHaveTextContent(o.discount.replace("{code}", ""));
	});

	it("shows the discount code and amount", () => {
		show({ discountCents: 200, discountCode: "WELCOME10", totalCents: 1910 });
		const summary = section(o.summary);
		expect(summary).toHaveTextContent(
			o.discount.replace("{code}", "WELCOME10"),
		);
		expect(summary).toHaveTextContent("−€2.00");
		expect(summary).toHaveTextContent("€19.10");
	});

	it("has no axe violations", async () => {
		const { container } = show({
			keys: [key({ id: "k-1" }), key({ id: "k-2", state: "refunded" })],
		});
		// jsdom computes no colours; Lighthouse checks contrast.
		await expectNoAxeViolations(container, { disable: ["color-contrast"] });
	});
});
