import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { expectNoAxeViolations } from "../../../test/axe";
import { pricedCart, pricedLine } from "../../../test/cart-fixtures";
import { SiteHeader } from "./SiteHeader";

vi.mock("next/navigation", () => ({
	useRouter: () => ({ push: vi.fn() }),
	usePathname: () => pathname,
}));

let pathname = "/en";

describe("SiteHeader", () => {
	it("shows category nav on store pages, hides it in the account area", () => {
		pathname = "/en";
		const { unmount } = render(<SiteHeader dict={en} lang="en" />);
		expect(
			screen.getByRole("link", { name: en.nav[1].label }),
		).toBeInTheDocument();
		unmount();
		pathname = "/en/account/orders";
		render(<SiteHeader dict={en} lang="en" />);
		expect(screen.queryByRole("link", { name: en.nav[1].label })).toBeNull();
		pathname = "/en";
	});

	it("wishlist has no page yet: a disabled button, not a dead link", () => {
		render(<SiteHeader dict={en} lang="en" />);
		expect(
			screen.getByRole("button", { name: en.header.wishlist }),
		).toBeDisabled();
		expect(screen.queryByRole("link", { name: en.header.wishlist })).toBeNull();
	});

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
				user={{
					id: "user-test_user",
					email: "a@b.lt",
					name: "test_user",
					image: null,
					demo: false,
				}}
			/>,
		);
		expect(
			screen.getByRole("button", { name: new RegExp(en.accountMenu.open) }),
		).toHaveTextContent("test_user");
		expect(screen.queryByRole("link", { name: en.header.register })).toBeNull();
		expect(screen.queryByRole("link", { name: en.header.login })).toBeNull();
	});
});

describe("SiteHeader cart", () => {
	it("cart icon opens the mini-cart with a count badge", () => {
		render(
			<SiteHeader
				dict={en}
				lang="en"
				cart={pricedCart([pricedLine({ qty: 2, lineCents: 2000 })])}
			/>,
		);
		expect(
			screen.getByRole("button", { name: en.cart.open }),
		).toHaveTextContent("2");
	});
});

describe("SiteHeader accessibility", () => {
	it("has no axe violations signed out or in", async () => {
		pathname = "/en";
		const { container, unmount } = render(<SiteHeader dict={en} lang="en" />);
		// jsdom computes no colours; Lighthouse checks contrast.
		await expectNoAxeViolations(container, { disable: ["color-contrast"] });
		unmount();
		const signedIn = render(
			<SiteHeader
				dict={en}
				lang="en"
				user={{
					id: "user-test_user",
					email: "a@b.lt",
					name: "test_user",
					image: null,
					demo: false,
				}}
				cart={pricedCart([pricedLine()])}
			/>,
		);
		await expectNoAxeViolations(signedIn.container, {
			disable: ["color-contrast"],
		});
	});
});
