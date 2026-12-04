import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { mockKeys, mockOrders } from "@/lib/account/mock";
import type { KeyView, OrderView } from "@/lib/orders/backend";

let session: { id: string; email: string; name: string } | null = null;
let pathname = "/en/account/orders";
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session }));
let backendOrders: OrderView[] = [];
const listOrders = vi.fn(async () => backendOrders);
const backendKeys: KeyView[] = [];
const listKeys = vi.fn(async () => backendKeys);
vi.mock("@/lib/orders/backend", () => ({ listOrders, listKeys }));
vi.mock("@/app/actions/keys", () => ({
	revealKey: vi.fn(),
	returnKey: vi.fn(),
}));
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
	session = { id: "user-test_user", email: "a@b.lt", name: "test_user" };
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

	it("keys library lists keys with vendor", async () => {
		render(await Keys(params));
		expect(screen.getAllByRole("row")).toHaveLength(mockKeys.length + 1);
		expect(screen.getByText(mockKeys[0].vendor)).toBeInTheDocument();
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
	it("lists the user's backend orders above the mock rows", async () => {
		backendOrders = [
			{
				id: "o-abcdefabcdef",
				status: "fulfilled",
				method: "paypal",
				email: "a@b.lt",
				subtotalCents: 999,
				feeCents: 70,
				totalCents: 1069,
				createdAt: "2026-12-02T10:00:00.000Z",
				items: [
					{ slug: "a", name: "Hades", vendor: "s", qty: 1, unitCents: 999 },
				],
				keys: [],
			},
		];
		render(await Orders(params));
		backendOrders = [];
		expect(listOrders).toHaveBeenCalledWith();
		const rows = screen.getAllByRole("row");
		expect(rows).toHaveLength(mockOrders.length + 2);
		expect(rows[1]).toHaveTextContent("o-abcdefabcdef");
		expect(rows[1]).toHaveTextContent("Hades");
		expect(rows[1]).toHaveTextContent("PayPal");
		expect(rows[1]).toHaveTextContent("€10.69");
	});

	const order = (over: Partial<OrderView>): OrderView => ({
		id: "o-abcdefabcdef",
		status: "fulfilled",
		method: "paypal",
		email: "a@b.lt",
		subtotalCents: 999,
		feeCents: 70,
		totalCents: 1069,
		createdAt: "2026-12-02T10:00:00.000Z",
		items: [{ slug: "a", name: "Hades", vendor: "s", qty: 1, unitCents: 999 }],
		keys: [],
		...over,
	});

	it("shows declined orders as declined", async () => {
		backendOrders = [order({ status: "declined" })];
		render(await Orders(params));
		backendOrders = [];
		expect(screen.getAllByRole("row")[1]).toHaveTextContent(t.status.declined);
	});

	it("notes the refunded amount on an order with a returned key", async () => {
		backendOrders = [
			order({
				keys: [
					{
						id: "k1",
						productName: "Hades",
						vendor: "s",
						unitCents: 999,
						state: "refunded",
						code: "",
					},
				],
			}),
		];
		render(await Orders(params));
		backendOrders = [];
		expect(screen.getAllByRole("row")[1]).toHaveTextContent(
			en.keys.returned.replace("{amount}", "€9.99"),
		);
	});
});

describe("keys from checkout", () => {
	const key = (over: Partial<KeyView>): KeyView => ({
		id: "k-aaaaaaaaaaaa",
		productName: "Hades",
		vendor: "PixelVault",
		unitCents: 999,
		state: "unrevealed",
		code: "",
		...over,
	});

	it("lists backend keys as rows linking to their order's key page", async () => {
		backendOrders = [
			{
				id: "o-abcdefabcdef",
				status: "fulfilled",
				method: "card",
				email: "a@b.lt",
				subtotalCents: 1499,
				feeCents: 0,
				totalCents: 1499,
				createdAt: "2026-12-02T10:00:00.000Z",
				items: [],
				keys: [
					key({}),
					key({
						id: "k-bbbbbbbbbbbb",
						productName: "Celeste",
						unitCents: 500,
						state: "revealed",
						code: "ABCDE-FGHIJ-KLMNO",
					}),
				],
			},
		];
		render(await Keys(params));
		backendOrders = [];
		expect(listOrders).toHaveBeenCalledWith();
		const rows = screen.getAllByRole("row");
		expect(rows).toHaveLength(mockKeys.length + 3);
		expect(rows[1]).toHaveTextContent("o-abcdefabcdef");
		expect(rows[1]).toHaveTextContent("Hades");
		expect(rows[1]).toHaveTextContent("€9.99");
		for (const row of [rows[1], rows[2]]) {
			expect(
				within(row).getByRole("link", { name: t.viewKey }),
			).toHaveAttribute("href", "/en/checkout/complete/o-abcdefabcdef");
		}
		expect(screen.queryByText("ABCDE-FGHIJ-KLMNO")).toBeNull();
	});

	it("mock rows link to their mock order's key page", async () => {
		render(await Keys(params));
		const row = screen.getAllByRole("row")[1];
		expect(within(row).getByRole("link", { name: t.viewKey })).toHaveAttribute(
			"href",
			`/en/checkout/complete/${mockKeys[0].orderId}`,
		);
	});
});
