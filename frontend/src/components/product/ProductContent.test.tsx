import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import type { ProductPageView } from "@/lib/catalog";
import { offer, productPage } from "../../../test/catalog-fixtures";
import { ProductContent } from "./ProductContent";

const renderPage = (page: ProductPageView = productPage()) =>
	render(<ProductContent page={page} dict={en} />);

const section = (name: string) => screen.getByRole("region", { name });

describe("ProductContent", () => {
	it("shows title and a facts grid: region, platform, type, refunds", () => {
		renderPage();
		expect(
			screen.getByRole("heading", { level: 1, name: "Elden Ring" }),
		).toBeInTheDocument();
		const facts = within(
			screen.getByRole("list", { name: en.product.facts.label }),
		);
		const items = facts.getAllByRole("listitem");
		expect(items).toHaveLength(4);
		expect(within(items[0]).getByText("GLOBAL")).toBeInTheDocument();
		expect(
			within(items[0]).getByText(en.product.facts.compatible),
		).toBeInTheDocument();
		expect(within(items[1]).getByText(en.platforms.steam)).toBeInTheDocument();
		expect(
			within(items[2]).getByText(en.product.facts.types.digital_key),
		).toBeInTheDocument();
		expect(
			within(items[3]).getByText(en.product.facts.refunds.instant),
		).toBeInTheDocument();
		expect(screen.queryByText(en.product.incompatible)).toBeNull();
	});

	it("says no refunds for direct top-ups", () => {
		const page = productPage();
		page.product.type = "direct_top_up";
		renderPage(page);
		expect(
			screen.getByText(en.product.facts.types.direct_top_up),
		).toBeInTheDocument();
		expect(screen.getByText(en.product.facts.refunds.none)).toBeInTheDocument();
	});

	it("prints which systems the product works on", () => {
		renderPage();
		expect(
			screen.getByText(
				`${en.product.worksOn} ${en.product.worksOnPlatforms.steam}`,
			),
		).toBeInTheDocument();
	});

	it("warns when the product can't be activated, but still lists offers", () => {
		const page = productPage();
		page.product.compatible = false;
		renderPage(page);
		expect(screen.getByText(en.product.incompatible)).toBeInTheDocument();
		expect(
			within(section(en.product.recommended)).getAllByRole("article"),
		).toHaveLength(2);
	});

	it("shows recommended offers with seller, rating, verified badge and price", () => {
		renderPage();
		const cards = within(section(en.product.recommended)).getAllByRole(
			"article",
		);
		expect(cards).toHaveLength(2);
		const first = within(cards[0]);
		expect(first.getByText("PixelVault")).toBeInTheDocument();
		expect(first.getByText("9.8")).toBeInTheDocument();
		expect(first.getByText(en.product.verified)).toBeInTheDocument();
		expect(first.getByText("€8.65")).toBeInTheDocument();
		expect(first.getByText("€10.18").tagName).toBe("S");
		const buy = first.getByRole("button", { name: en.product.buy });
		expect(buy).toHaveAttribute("type", "button");
	});

	it("lists other offers in the given order without a verified badge for unverified sellers", () => {
		renderPage(
			productPage({
				others: [
					offer({ sellerName: "Cheap", verified: false, final: "€5.00" }),
					offer({ sellerName: "Pricey", verified: false, final: "€9.00" }),
				],
			}),
		);
		const rows = within(section(en.product.others)).getAllByRole("article");
		expect(
			rows.map((r) => within(r).getByText(/Cheap|Pricey/).textContent),
		).toEqual(["Cheap", "Pricey"]);
		expect(within(rows[0]).queryByText(en.product.verified)).toBeNull();
	});

	it("shows a no-offers message when there are none", () => {
		renderPage(productPage({ recommended: [], others: [] }));
		expect(screen.getByText(en.product.noOffers)).toBeInTheDocument();
		expect(
			screen.queryByRole("region", { name: en.product.recommended }),
		).toBeNull();
		expect(
			screen.queryByRole("region", { name: en.product.others }),
		).toBeNull();
	});

	it("shows description and details, hiding unknown ones", () => {
		const page = productPage();
		page.product.publisher = null;
		renderPage(page);
		const details = section(en.product.details);
		expect(within(details).getByText("English, German")).toBeInTheDocument();
		expect(within(details).getByText("2022-02-25")).toBeInTheDocument();
		expect(within(details).getByText("Ironmoss, Redbrook")).toBeInTheDocument();
		expect(within(details).queryByText(en.product.publisher)).toBeNull();
		expect(screen.getByText("A mock description.")).toBeInTheDocument();
	});

	it("shows minimum specs only when present", () => {
		renderPage();
		const specs = section(en.product.minSpecs);
		expect(within(specs).getByText("NVIDIA GTX 960")).toBeInTheDocument();
		const page = productPage();
		page.product.minSpecs = null;
		renderPage(page);
		expect(
			screen.getAllByRole("region", { name: en.product.minSpecs }),
		).toHaveLength(1);
	});

	it("renders the static mock widgets from the dictionary", () => {
		renderPage();
		for (const text of [
			en.product.watchers,
			en.product.wishlisted,
			en.product.cashback,
			en.product.trustpilot,
			en.product.scamadviser,
			en.product.newsletter.title,
		]) {
			expect(screen.getByText(text)).toBeInTheDocument();
		}
	});

	it("renders offers from sellers sharing a name without key clashes", () => {
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		renderPage(
			productPage({
				others: [offer({ sellerName: "Twin" }), offer({ sellerName: "Twin" })],
			}),
		);
		expect(
			within(section(en.product.others)).getAllByRole("article"),
		).toHaveLength(2);
		expect(errors).not.toHaveBeenCalled();
		errors.mockRestore();
	});

	it("shows the featured offer on the side with buy and add to cart", () => {
		renderPage();
		const featured = within(section(en.product.featured));
		expect(featured.getByText("€8.65")).toBeInTheDocument();
		expect(
			featured.getByRole("button", { name: en.product.buy }),
		).toBeInTheDocument();
		expect(
			featured.getByRole("button", { name: en.card.addToCart }),
		).toBeInTheDocument();
		// 3 offers in the fixture: featured + 2 more, cheapest is the card price.
		expect(featured.getByText("+2 offers from €8.65")).toBeInTheDocument();
	});

	it("features the cheapest other offer when nothing is recommended", () => {
		renderPage(
			productPage({
				recommended: [],
				others: [
					offer({ sellerName: "Solo", final: "€5.00", verified: false }),
				],
			}),
		);
		const featured = within(section(en.product.featured));
		expect(featured.getByText("€5.00")).toBeInTheDocument();
		expect(featured.queryByText(/offers from/)).toBeNull();
	});

	it("has no featured offer without offers", () => {
		renderPage(productPage({ recommended: [], others: [] }));
		expect(
			screen.queryByRole("region", { name: en.product.featured }),
		).toBeNull();
	});

	it("lists offers before the description", () => {
		renderPage();
		const order = [
			en.product.recommended,
			en.product.others,
			en.product.description,
		].map((name) => section(name));
		expect(
			order[0].compareDocumentPosition(order[1]) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		expect(
			order[1].compareDocumentPosition(order[2]) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	});
});
