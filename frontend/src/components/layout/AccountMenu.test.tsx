import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { AccountMenu } from "./AccountMenu";

const signOut = vi.hoisted(() => vi.fn(async () => ({})));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/auth/auth-client", () => ({ authClient: { signOut } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const setup = (balanceCents: number | null = 0) =>
	render(
		<AccountMenu
			labels={en.accountMenu}
			lang="en"
			name="test_user"
			image={null}
			balanceCents={balanceCents}
		/>,
	);
const trigger = () =>
	screen.getByRole("button", { name: new RegExp(en.accountMenu.open) });

describe("AccountMenu", () => {
	it("shows the user's avatar on the trigger and in the menu", async () => {
		const image = "http://localhost:9100/codevault-assets/avatars/u/a.webp";
		const { container } = render(
			<AccountMenu
				labels={en.accountMenu}
				lang="en"
				name="test_user"
				image={image}
				balanceCents={0}
			/>,
		);
		expect(trigger().querySelector("img")).toHaveAttribute("src", image);
		await userEvent.click(trigger());
		expect(container.querySelectorAll(`img[src="${image}"]`)).toHaveLength(2);
	});

	it("shows the initial when the user has no avatar", () => {
		setup();
		expect(trigger()).toHaveTextContent(/^T/);
		expect(trigger().querySelector("img")).toBeNull();
	});

	it("closed by default, shows name", () => {
		setup();
		expect(trigger()).toHaveAttribute("aria-expanded", "false");
		expect(trigger()).toHaveTextContent("test_user");
		expect(screen.queryByRole("menu")).toBeNull();
	});

	it("opens with account links and sign-out", async () => {
		setup();
		await userEvent.click(trigger());
		const menu = screen.getByRole("menu");
		expect(within(menu).getByText("test_user")).toBeInTheDocument();
		// No wishlist page yet: shown, but disabled rather than a dead link.
		const favorites = within(menu).getByRole("menuitem", {
			name: en.accountMenu.favorites,
		});
		expect(favorites).toHaveAttribute("aria-disabled", "true");
		expect(favorites).not.toHaveAttribute("href");
		const balance = within(menu).getByRole("menuitem", {
			name: new RegExp(en.accountMenu.balance),
		});
		expect(balance).toHaveAttribute("href", "/en/account/balance");
		expect(
			within(menu).getByRole("menuitem", { name: en.accountMenu.account }),
		).toHaveAttribute("href", "/en/account");
		expect(
			within(menu).getByRole("menuitem", { name: en.accountMenu.orders }),
		).toHaveAttribute("href", "/en/account/orders");
		expect(
			within(menu).getByRole("menuitem", { name: en.accountMenu.keys }),
		).toHaveAttribute("href", "/en/account/keys");
		const logout = within(menu).getByRole("menuitem", {
			name: en.accountMenu.logout,
		});
		await userEvent.click(logout);
		expect(signOut).toHaveBeenCalledOnce();
		expect(router.push).toHaveBeenCalledWith("/en");
		expect(router.refresh).toHaveBeenCalled();
	});

	it("shows the wallet balance", async () => {
		setup(1234);
		await userEvent.click(trigger());
		const balance = screen.getByRole("menuitem", {
			name: new RegExp(en.accountMenu.balance),
		});
		expect(balance).toHaveTextContent("€12.34");
	});

	it("shows no amount when the balance is unknown", async () => {
		setup(null);
		await userEvent.click(trigger());
		const balance = screen.getByRole("menuitem", {
			name: new RegExp(en.accountMenu.balance),
		});
		expect(balance).not.toHaveTextContent("€");
	});

	it("Escape closes and returns focus", async () => {
		setup();
		await userEvent.click(trigger());
		fireEvent.keyDown(document, { key: "Escape" });
		expect(screen.queryByRole("menu")).toBeNull();
		expect(trigger()).toHaveFocus();
	});

	it("outside click closes", async () => {
		setup();
		await userEvent.click(trigger());
		await userEvent.click(document.body);
		expect(screen.queryByRole("menu")).toBeNull();
	});
});
