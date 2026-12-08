import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { AccountNav } from "./AccountNav";

vi.mock("next/navigation", () => ({ usePathname: () => "/en/account" }));

describe("AccountNav", () => {
	it("Add funds opens the wallet top-up", () => {
		render(<AccountNav labels={en.account.nav} lang="en" />);
		expect(
			screen.getByRole("link", { name: en.account.nav.addFunds }),
		).toHaveAttribute("href", "/en/account/balance");
	});
});
