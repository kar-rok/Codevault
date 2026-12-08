import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BrandTile } from "./BrandTile";

describe("BrandTile", () => {
	it("shows the brand title as text without an image key", () => {
		const { container } = render(
			<BrandTile
				brand={{ slug: "psn", title: "PSN", imageKey: null }}
				lang="en"
			/>,
		);
		expect(screen.getByRole("link", { name: "PSN" })).toHaveTextContent("PSN");
		expect(container.querySelector("img")).toBeNull();
	});

	it("shows the logo named after the brand with an image key", () => {
		render(
			<BrandTile
				brand={{ slug: "psn", title: "PSN", imageKey: "brands/psn.webp" }}
				lang="en"
			/>,
		);
		expect(screen.getByRole("img", { name: "PSN" })).toHaveAttribute(
			"src",
			expect.stringContaining("brands/psn.webp"),
		);
	});
});
