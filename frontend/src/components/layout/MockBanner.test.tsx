import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { expectNoAxeViolations } from "../../../test/axe";
import { MockBanner } from "./MockBanner";

describe("MockBanner", () => {
	it("says the site is a mock homework project, as a note", async () => {
		const { container } = render(<MockBanner text={en.mock.banner} />);
		expect(screen.getByRole("note")).toHaveTextContent(
			"Mock site, for education purposes only. Built as homework for an internship: no real payments, keys or personal data.",
		);
		expect(screen.queryByRole("button")).toBeNull();
		await expectNoAxeViolations(container, { disable: ["color-contrast"] });
	});
});
