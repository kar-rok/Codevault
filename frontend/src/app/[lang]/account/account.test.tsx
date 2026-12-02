import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { mockKeys, mockOrders } from "@/lib/account/mock";

let session: { username: string; email: string } | null = null;
let pathname = "/en/account/orders";
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session }));
vi.mock("next/headers", () => ({
	headers: async () => new Headers({ "x-pathname": pathname }),
}));
vi.mock("next/navigation", () => ({
	usePathname: () => pathname,
	notFound: () => {
		throw new Error("NEXT_NOT_FOUND");
	},
	redirect: (to: string) => {
		throw new Error(`REDIRECT ${to}`);
	},
}));

const { default: Layout } = await import("./layout");
const { default: Overview } = await import("./page");
const { default: Orders } = await import("./orders/page");
const { default: Keys } = await import("./keys/page");
const { default: Balance } = await import("./balance/page");
const { default: Transactions } = await import("./balance/transactions/page");
const { default: Cashback } = await import("./balance/cashback/page");
const { default: Bonus } = await import("./balance/bonus/page");
const { default: Redeem } = await import("./balance/redeem/page");
const { default: Tickets } = await import("./tickets/page");
const { default: Personal } = await import("./settings/page");
const { default: Connected } = await import("./settings/connected-apps/page");
const { default: Mfa } = await import("./settings/mfa/page");

const t = en.account;
const params = { params: Promise.resolve({ lang: "en" }) } as never;
const layout = () =>
	Layout({
		params: Promise.resolve({ lang: "en" }),
		children: <p>child</p>,
	} as never);

beforeEach(() => {
	session = { username: "test_user", email: "a@b.lt" };
	pathname = "/en/account/orders";
});

describe("account area", () => {
	it("redirects to login with next when logged out", async () => {
		session = null;
		await expect(layout()).rejects.toThrow(
			`REDIRECT /en/login?next=${encodeURIComponent("/en/account/orders")}`,
		);
	});

	it("pages redirect on their own when the session is gone", async () => {
		session = null;
		await expect(Orders(params)).rejects.toThrow("REDIRECT /en/login?next=");
	});

	it("sidebar groups sections and marks the current page", async () => {
		pathname = "/en/account/settings/mfa";
		render(await layout());
		const nav = screen.getByRole("navigation", { name: t.nav.label });
		for (const name of [
			t.nav.overview,
			t.nav.loginHistory,
			t.nav.wallet,
			t.nav.orders,
			t.nav.keys,
			t.nav.tickets,
			t.nav.personal,
			t.nav.connectedApps,
			t.nav.mfa,
		]) {
			expect(within(nav).getByRole("link", { name })).toBeInTheDocument();
		}
		expect(within(nav).getByRole("link", { name: t.nav.mfa })).toHaveAttribute(
			"aria-current",
			"page",
		);
		expect(within(nav).queryByRole("link", { name: /password/i })).toBeNull();
		const settings = within(nav).getByText(t.nav.settings).closest("details");
		expect(settings).toHaveAttribute("open");
		const balance = within(nav).getByText(t.nav.balance).closest("details");
		expect(balance).not.toHaveAttribute("open");
	});

	it("balance group has every wallet page and add funds searches gift cards", async () => {
		pathname = "/en/account/balance/redeem";
		render(await layout());
		const nav = screen.getByRole("navigation", { name: t.nav.label });
		for (const name of [
			t.nav.wallet,
			t.nav.transactions,
			t.nav.cashback,
			t.nav.bonus,
			t.nav.redeem,
		]) {
			expect(within(nav).getByRole("link", { name })).toBeInTheDocument();
		}
		expect(
			within(nav).getByRole("link", { name: t.nav.redeem }),
		).toHaveAttribute("aria-current", "page");
		expect(
			within(nav).getByRole("link", { name: t.nav.addFunds }),
		).toHaveAttribute("href", "/en/all?text=Codevault%20Gift%20Card");
	});

	it("redeem has a code field and apply", async () => {
		render(await Redeem(params));
		expect(
			screen.getByRole("heading", { level: 2, name: t.redeemTitle }),
		).toBeInTheDocument();
		expect(screen.getByLabelText(t.redeemCode)).toBeInTheDocument();
		expect(screen.getByRole("button", { name: t.apply })).toBeDisabled();
	});

	it("bonus, cashback and transactions render their stubs", async () => {
		render(await Bonus(params));
		expect(screen.getByText(t.availableToTransfer)).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: t.transferToWallet }),
		).toBeDisabled();
		render(await Cashback(params));
		expect(screen.getByText(t.cashbackBalance)).toBeInTheDocument();
		expect(screen.getAllByText(t.noResults).length).toBeGreaterThan(0);
		render(await Transactions(params));
		expect(
			screen.getByRole("textbox", { name: t.transactionId }),
		).toBeInTheDocument();
		expect(screen.getByRole("button", { name: t.exportCsv })).toBeDisabled();
		expect(screen.getAllByRole("row").length).toBeGreaterThan(1);
	});

	it("overview shows profile, balance and latest purchases", async () => {
		render(await Overview(params));
		expect(
			screen.getByRole("heading", { level: 1, name: t.nav.overview }),
		).toBeInTheDocument();
		expect(screen.getByText("test_user")).toBeInTheDocument();
		expect(screen.getByText("a@b.lt")).toBeInTheDocument();
		expect(screen.getByText(t.totalBalance)).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: t.walletOverview }),
		).toHaveAttribute("href", "/en/account/balance");
		expect(screen.getByRole("link", { name: t.viewKeys })).toHaveAttribute(
			"href",
			"/en/account/keys",
		);
	});

	it("orders table lists mock orders with status", async () => {
		render(await Orders(params));
		expect(
			screen.getByRole("searchbox", { name: t.searchOrders }),
		).toBeInTheDocument();
		const rows = screen.getAllByRole("row");
		expect(rows).toHaveLength(mockOrders.length + 1);
		expect(screen.getAllByText(t.status.fulfilled).length).toBeGreaterThan(0);
		expect(screen.getAllByText(t.status.incomplete).length).toBeGreaterThan(0);
	});

	it("keys library lists keys with seller", async () => {
		render(await Keys(params));
		expect(screen.getAllByRole("row")).toHaveLength(mockKeys.length + 1);
		expect(screen.getByText(mockKeys[0].seller)).toBeInTheDocument();
	});

	it("balance, tickets and mfa render their stubs", async () => {
		render(await Balance(params));
		expect(screen.getByText(t.giftCard)).toBeInTheDocument();
		render(await Tickets(params));
		expect(screen.getByText(t.noTickets)).toBeInTheDocument();
		render(await Mfa(params));
		expect(screen.getByRole("button", { name: t.mfaTurnOn })).toBeDisabled();
	});

	it("personal info shows the user's cards", async () => {
		render(await Personal(params));
		for (const h of [
			t.username,
			t.personalDetails,
			t.invoiceDetails,
			t.verification,
		]) {
			expect(screen.getByText(h)).toBeInTheDocument();
		}
	});

	it("connected apps offer disabled Connect for every provider", async () => {
		render(await Connected(params));
		for (const p of [
			"Facebook",
			"X",
			"Steam",
			"Google",
			"Twitch",
			"Discord",
			"Apple",
		]) {
			expect(
				screen.getByRole("button", { name: `${t.connect} ${p}` }),
			).toBeDisabled();
		}
	});
});

describe("orders from checkout", () => {
	it("lists the user's checkout orders above the mock rows", async () => {
		(globalThis as { __cvOrders?: unknown }).__cvOrders = undefined;
		const { createOrder } = await import("@/lib/orders/store");
		const mine = createOrder({
			owner: "test_user",
			lines: [
				{ slug: "a", seller: "s", name: "Hades", qty: 1, unitCents: 999 },
			],
			subtotalCents: 999,
			feeCents: 70,
			totalCents: 1069,
			method: "paypal",
			status: "fulfilled",
		});
		createOrder({ ...mine, owner: "someone_else" });
		render(await Orders(params));
		const rows = screen.getAllByRole("row");
		expect(rows).toHaveLength(mockOrders.length + 2);
		expect(rows[1]).toHaveTextContent(mine.id);
		expect(rows[1]).toHaveTextContent("Hades");
		expect(rows[1]).toHaveTextContent("PayPal");
		expect(rows[1]).toHaveTextContent("€10.69");
	});
});
