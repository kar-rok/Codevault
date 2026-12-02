import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { SiteHeader } from "./SiteHeader";

vi.mock("next/navigation", () => ({
	useRouter: () => ({ push: vi.fn() }),
	usePathname: () => "/en",
}));

describe("SiteHeader", () => {
	it("logged out: log in and register links", () => {
		render(<SiteHeader dict={en} lang="en" />);
		expect(
			screen.getByRole("link", { name: en.header.register }),
		).toHaveAttribute("href", "/en/register");
		expect(
			screen.queryByRole("button", { name: new RegExp(en.accountMenu.open) }),
		).toBeNull();
	});

	it("logged in: account menu instead of login links", () => {
		render(
			<SiteHeader
				dict={en}
				lang="en"
				user={{ username: "test_user", email: "a@b.lt" }}
			/>,
		);
		expect(
			screen.getByRole("button", { name: new RegExp(en.accountMenu.open) }),
		).toHaveTextContent("test_user");
		expect(screen.queryByRole("link", { name: en.header.register })).toBeNull();
		expect(screen.queryByRole("link", { name: en.header.login })).toBeNull();
	});
});
