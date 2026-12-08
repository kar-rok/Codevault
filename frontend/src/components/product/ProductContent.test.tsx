import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import type { ProductPageView } from "@/lib/catalog";
import { expectNoAxeViolations } from "../../../test/axe";
import { offer, productPage } from "../../../test/catalog-fixtures";
import { ProductContent } from "./ProductContent";

const renderPage = (page: ProductPageView = productPage()) =>
	render(<ProductContent page={page} dict={en} lang="en" />);

// UK key shown to a viewer in Lithuania.
function restricted(): ProductPageView {
	const page = productPage();
	page.product.compatible = false;
	page.product.regionLabel = "United Kingdom";
	page.product.supportedCountries = ["GB", "IE"];
	page.viewerCountry = "LT";
	return page;
}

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
		expect(
			screen.queryByRole("button", { name: en.product.restrictions.link }),
		).toBeNull();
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
		renderPage(restricted());
		const warning = screen.getByText(/Can't be activated in Lithuania/);
		expect(warning.closest("[role=alert]")).toBeNull();
		const find = screen.getByRole("link", {
			name: en.product.restrictions.findOne,
		});
		expect(find).toHaveAttribute(
			"href",
			`/en/all?text=${encodeURIComponent("Elden Ring")}`,
		);
		expect(
			within(section(en.product.recommended)).getAllByRole("article"),
		).toHaveLength(2);
	});

	it("opens a region restrictions popup with a searchable country list", async () => {
		const user = userEvent.setup();
		renderPage(restricted());
		await user.click(
			screen.getByRole("button", { name: en.product.restrictions.link }),
		);
		const dialog = within(screen.getByRole("dialog"));
		expect(
			dialog.getByRole("heading", { name: /cannot be activated in Lithuania/ }),
		).toBeInTheDocument();
		expect(dialog.getByText("UNITED KINGDOM")).toBeInTheDocument();
		expect(dialog.getByText("LITHUANIA")).toBeInTheDocument();
		const list = within(
			dialog.getByRole("list", { name: en.product.restrictions.allowed }),
		);
		expect(list.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
			"Ireland",
			"United Kingdom",
		]);
		await user.type(
			dialog.getByRole("searchbox", { name: en.product.restrictions.search }),
			"king",
		);
		expect(list.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
			"United Kingdom",
		]);
		await user.click(
			dialog.getByRole("button", { name: en.product.restrictions.close }),
		);
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("shows recommended offers with vendor, rating, verified badge and price", () => {
		renderPage();
		const cards = within(section(en.product.recommended)).getAllByRole(
			"article",
		);
		expect(cards).toHaveLength(2);
		const first = within(cards[0]);
		expect(first.getByText("PixelVault")).toBeInTheDocument();
		expect(first.getByText("9.80")).toBeInTheDocument();
		expect(first.getByText(en.product.verified)).toBeInTheDocument();
		expect(first.getByText("€8.65")).toBeInTheDocument();
		expect(first.getByText("€10.18").tagName).toBe("S");
		const buy = first.getByRole("button", { name: en.product.buy });
		expect(buy).toHaveAttribute("type", "button");
	});

	it("lists other offers in the given order without a verified badge for unverified vendors", () => {
		renderPage(
			productPage({
				others: [
					offer({ vendorName: "Cheap", verified: false, final: "€5.00" }),
					offer({ vendorName: "Pricey", verified: false, final: "€9.00" }),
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

	it("features an in-stock offer over a sold-out recommended one", () => {
		renderPage(
			productPage({
				recommended: [offer({ vendorName: "Gone", inStock: 0 })],
				others: [offer({ vendorName: "Left", inStock: 2 })],
			}),
		);
		const featured = within(section(en.product.featured));
		expect(featured.getByText("Left")).toBeInTheDocument();
		expect(
			featured.getByRole("button", { name: en.product.buy }),
		).toBeEnabled();
		expect(featured.queryByText(en.product.outOfStock)).toBeNull();
		const recommended = within(section(en.product.recommended));
		expect(
			recommended.getByRole("button", { name: en.product.buy }),
		).toBeDisabled();
		expect(recommended.getByText(en.product.outOfStock)).toBeInTheDocument();
	});

	it("disables buying when every offer is out of stock", () => {
		renderPage(
			productPage({
				recommended: [offer({ vendorName: "Gone", inStock: 0 })],
				others: [],
			}),
		);
		const featured = within(section(en.product.featured));
		expect(
			featured.getByRole("button", { name: en.product.buy }),
		).toBeDisabled();
		expect(
			featured.getByRole("button", { name: en.card.addToCart }),
		).toBeDisabled();
		expect(featured.getByText(en.product.outOfStock)).toBeInTheDocument();
	});

	it("features the cheapest other offer when nothing is recommended", () => {
		renderPage(
			productPage({
				recommended: [],
				others: [
					offer({ vendorName: "Solo", final: "€5.00", verified: false }),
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

describe("ProductContent accessibility", () => {
	it("has no axe violations", async () => {
		const { container } = renderPage();
		// jsdom computes no colours; Lighthouse checks contrast.
		await expectNoAxeViolations(container, { disable: ["color-contrast"] });
	});
});
