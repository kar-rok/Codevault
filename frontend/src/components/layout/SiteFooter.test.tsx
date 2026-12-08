import { render } from "@testing-library/react";
import { describe, it } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { expectNoAxeViolations } from "../../../test/axe";
import { SiteFooter } from "./SiteFooter";

describe("SiteFooter", () => {
	it("has no axe violations", async () => {
		const { container } = render(<SiteFooter dict={en} lang="en" />);
		// jsdom computes no colours; Lighthouse checks contrast.
		await expectNoAxeViolations(container, { disable: ["color-contrast"] });
	});
});
