import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { productHref } from "@/lib/routes";
import { expectNoAxeViolations } from "../../../test/axe";
import { product } from "../../../test/catalog-fixtures";
import { Hero } from "./Hero";

const covered = (i: number) =>
	product({
		slug: `game-${i}`,
		name: `Game ${i}`,
		imageKey: `covers/game-${i}.webp`,
		final: `€${i}.99`,
		platform: i % 2 ? "psn" : "steam",
	});

describe("Hero", () => {
	it("the banner opens the first covered product with name, platform, price and View deal", async () => {
		const products = [
			product({ slug: "no-cover", name: "No Cover", imageKey: null }),
			covered(1),
			covered(2),
			covered(3),
			covered(4),
			covered(5),
		];
		const { container } = render(
			<Hero products={products} lang="en" dict={en} />,
		);
		const hero = screen.getByRole("region", { name: en.home.hero });
		const banner = within(hero).getAllByRole("link")[0];
		expect(banner).toHaveAttribute("href", productHref("en", "game-1"));
		expect(banner).toHaveTextContent("Game 1");
		expect(banner).toHaveTextContent(en.platforms.psn);
		expect(banner).toHaveTextContent("€1.99");
		expect(banner).toHaveTextContent(en.home.viewDeal);
		await expectNoAxeViolations(container, { disable: ["color-contrast"] });
	});

	it("shows the next three covered products as tiles named after them", () => {
		render(
			<Hero products={[1, 2, 3, 4, 5].map(covered)} lang="en" dict={en} />,
		);
		for (const i of [2, 3, 4]) {
			expect(screen.getByRole("link", { name: `Game ${i}` })).toHaveAttribute(
				"href",
				productHref("en", `game-${i}`),
			);
		}
		expect(screen.queryByRole("link", { name: "Game 5" })).toBeNull();
		expect(screen.getAllByRole("link")).toHaveLength(4);
	});

	it("renders nothing without a covered product", () => {
		const { container } = render(
			<Hero
				products={[product(), product({ slug: "b" })]}
				lang="en"
				dict={en}
			/>,
		);
		expect(container).toBeEmptyDOMElement();
	});
});
