import { cleanup, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import type { KeyView, OrderView, OwnedKey } from "@/lib/orders/backend";
import { expectNoAxeViolations } from "../../../../test/axe";

let session: { id: string; email: string; name: string } | null = null;
let pathname = "/en/account/orders";
vi.mock("@/lib/auth/session", () => ({
	getSession: async () => session,
	currentSession: async () =>
		session && { user: { ...session, twoFactorEnabled: false } },
}));
let backendOrders: OrderView[] = [];
const listOrders = vi.fn(async () => backendOrders);
let backendKeys: OwnedKey[] = [];
const listKeys = vi.fn(async () => backendKeys);
vi.mock("@/lib/orders/backend", () => ({ listOrders, listKeys }));
vi.mock("@/lib/account/wallet", () => ({
	getBalance: async () => ({ balanceCents: 2000, cashbackCents: 0 }),
}));
vi.mock("@/app/actions/keys", () => ({
	revealKey: vi.fn(),
	returnKey: vi.fn(),
}));
vi.mock("next/headers", () => ({
	headers: async () => new Headers({ "x-pathname": pathname }),
}));
vi.mock("next/navigation", () => ({
	usePathname: () => pathname,
	useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
	useSearchParams: () => new URLSearchParams(),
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
const { default: Mfa } = await import("./settings/mfa/page");

const t = en.account;
const params = {
	params: Promise.resolve({ lang: "en" }),
	searchParams: Promise.resolve({}),
} as never;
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

	it("balance group has every wallet page and add funds opens the top-up", async () => {
		pathname = "/en/account/balance/redeem";
		render(await layout());
		const nav = screen.getByRole("navigation", { name: t.nav.label });
		for (const name of [
			t.nav.wallet,
			t.nav.transactions,
			t.nav.cashback,
			t.nav.redeem,
		]) {
			expect(within(nav).getByRole("link", { name })).toBeInTheDocument();
		}
		expect(
			within(nav).getByRole("link", { name: t.nav.redeem }),
		).toHaveAttribute("aria-current", "page");
		expect(
			within(nav).getByRole("link", { name: t.nav.addFunds }),
		).toHaveAttribute("href", "/en/account/balance");
	});

	it("overview shows profile, balance and latest purchases", async () => {
		const owned = (id: string, productName: string): OwnedKey => ({
			id,
			productName,
			imageKey: null,
			vendor: "PixelVault",
			unitCents: 999,
			state: "unrevealed",
			code: "",
			refundCents: 0,
			refundTo: "none",
			refundOwed: false,
		});
		// Newest first, as the backend lists them.
		backendKeys = [
			owned("k-aaaaaaaaaaa1", "Hades"),
			owned("k-aaaaaaaaaaa2", "Celeste"),
			owned("k-aaaaaaaaaaa3", "Minecraft"),
			owned("k-aaaaaaaaaaa4", "Elden Ring"),
		];
		render(await Overview(params));
		backendKeys = [];
		const latest = screen.getByRole("list", { name: t.latestPurchases });
		expect(within(latest).getAllByRole("listitem")).toHaveLength(3);
		for (const name of ["Hades", "Celeste", "Minecraft"]) {
			expect(within(latest).getByText(name)).toBeInTheDocument();
		}
		expect(screen.queryByText("Elden Ring")).toBeNull();
		expect(
			screen.getByRole("heading", { level: 1, name: t.nav.overview }),
		).toBeInTheDocument();
		expect(screen.getByText("test_user")).toBeInTheDocument();
		expect(screen.getByText("a@b.lt")).toBeInTheDocument();
		expect(screen.getByText(t.totalBalance)).toBeInTheDocument();
		expect(screen.getAllByText("€20.00").length).toBeGreaterThan(0);
		expect(
			screen.getByRole("link", { name: t.walletOverview }),
		).toHaveAttribute("href", "/en/account/balance");
		expect(screen.getByRole("link", { name: t.viewKeys })).toHaveAttribute(
			"href",
			"/en/account/keys",
		);
	});

	it("orders and keys pages render only backend rows", async () => {
		render(await Orders(params));
		expect(
			screen.getByRole("searchbox", { name: t.searchOrders }),
		).toBeInTheDocument();
		expect(screen.getAllByRole("row")).toHaveLength(1);
		expect(screen.queryByText(/o-8f3k2d|o-7a1m9q/)).toBeNull();
		cleanup();
		render(await Keys(params));
		expect(screen.getAllByRole("row")).toHaveLength(1);
		expect(screen.queryByText(/k-mock/)).toBeNull();
	});

	it("mfa offers turning it on", async () => {
		render(await Mfa(params));
		expect(screen.getByRole("button", { name: t.mfaTurnOn })).toBeEnabled();
	});
});

describe("orders from checkout", () => {
	it("lists the user's backend orders", async () => {
		backendOrders = [
			{
				id: "o-abcdefabcdef",
				status: "fulfilled",
				method: "bank-seb",
				email: "a@b.lt",
				subtotalCents: 999,
				discountCents: 0,
				discountCode: "",
				feeCents: 70,
				totalCents: 1069,
				createdAt: "2026-12-02T10:00:00.000Z",
				paidAt: null,
				declineReason: null,
				paymentIntentId: "",
				items: [
					{
						slug: "a",
						name: "Hades",
						vendor: "s",
						qty: 1,
						unitCents: 999,
						imageKey: null,
					},
				],
				keys: [],
			},
		];
		render(await Orders(params));
		backendOrders = [];
		expect(listOrders).toHaveBeenCalledWith();
		const rows = screen.getAllByRole("row");
		expect(rows).toHaveLength(2);
		expect(rows[1]).toHaveTextContent("o-abcdefabcdef");
		expect(rows[1]).toHaveTextContent("Hades");
		expect(rows[1]).toHaveTextContent("SEB (test bank)");
		expect(rows[1]).toHaveTextContent("€10.69");
		expect(
			within(rows[1]).getByRole("link", {
				name: t.detailsFor.replace("{id}", "o-abcdefabcdef"),
			}),
		).toHaveAttribute("href", "/en/account/orders/o-abcdefabcdef");
	});

	const order = (over: Partial<OrderView>): OrderView => ({
		id: "o-abcdefabcdef",
		status: "fulfilled",
		method: "bank-seb",
		email: "a@b.lt",
		subtotalCents: 999,
		discountCents: 0,
		discountCode: "",
		feeCents: 70,
		totalCents: 1069,
		createdAt: "2026-12-02T10:00:00.000Z",
		paidAt: null,
		declineReason: null,
		paymentIntentId: "",
		items: [
			{
				slug: "a",
				name: "Hades",
				vendor: "s",
				qty: 1,
				unitCents: 999,
				imageKey: null,
			},
		],
		keys: [],
		...over,
	});

	it("order detail shows the discount line", async () => {
		backendOrders = [
			order({
				subtotalCents: 2000,
				discountCents: 200,
				discountCode: "WELCOME10",
				totalCents: 1849,
			}),
		];
		render(await Orders(params));
		backendOrders = [];
		const row = screen.getAllByRole("row")[1];
		expect(row).toHaveTextContent(
			t.discountNote
				.replace("{code}", "WELCOME10")
				.replace("{amount}", "€2.00"),
		);
		expect(row).toHaveTextContent("€18.49");
	});

	it("shows declined orders as declined", async () => {
		backendOrders = [order({ status: "declined" })];
		render(await Orders(params));
		backendOrders = [];
		expect(screen.getAllByRole("row")[1]).toHaveTextContent(t.status.declined);
	});

	it("notes what returned keys actually gave back", async () => {
		const returned = (refundCents: number, refundTo: KeyView["refundTo"]) =>
			order({
				keys: [
					{
						id: "k1",
						productName: "Hades",
						vendor: "s",
						unitCents: 999,
						state: "refunded",
						code: "",
						refundCents,
						refundTo,
						refundOwed: false,
						imageKey: null,
					},
				],
			});
		backendOrders = [returned(979, "wallet")];
		render(await Orders(params));
		expect(screen.getAllByRole("row")[1]).toHaveTextContent(
			t.returned.replace("{amount}", "€9.79"),
		);
		cleanup();
		backendOrders = [returned(0, "none")];
		render(await Orders(params));
		backendOrders = [];
		expect(screen.getAllByRole("row")[1]).toHaveTextContent(t.returnedNoRefund);
	});
});

describe("order search", () => {
	const named = (id: string, name: string): OrderView => ({
		id,
		status: "fulfilled",
		method: "wallet",
		email: "a@b.lt",
		subtotalCents: 1000,
		discountCents: 0,
		discountCode: "",
		feeCents: 0,
		totalCents: 1000,
		createdAt: "2026-12-02T10:00:00.000Z",
		paidAt: null,
		declineReason: null,
		paymentIntentId: "",
		items: [
			{ slug: "a", name, vendor: "s", qty: 1, unitCents: 1000, imageKey: null },
		],
		keys: [],
	});
	const search = (q: string | string[]) =>
		({
			params: Promise.resolve({ lang: "en" }),
			searchParams: Promise.resolve({ q }),
		}) as never;

	beforeEach(() => {
		backendOrders = [
			named("o-aaaaaaaaaaaa", "Hades"),
			named("o-bbbbbbbbbbbb", "Elden Ring"),
		];
	});

	it("filters by product name and keeps the query in the box", async () => {
		render(await Orders(search("  elden ")));
		const rows = screen.getAllByRole("row");
		expect(rows).toHaveLength(2);
		expect(rows[1]).toHaveTextContent("o-bbbbbbbbbbbb");
		const box = screen.getByRole("searchbox", { name: t.searchOrders });
		expect(box).toHaveValue("elden");
		expect(box).toHaveAttribute("name", "q");
		expect(box).toHaveAttribute("maxLength", "100");
		expect(box.closest("form")).toHaveAttribute("method", "get");
		expect(box.closest("form")).toHaveAttribute("action", "/en/account/orders");
	});

	it("filters by order id fragment", async () => {
		render(await Orders(search("AAAA")));
		const rows = screen.getAllByRole("row");
		expect(rows).toHaveLength(2);
		expect(rows[1]).toHaveTextContent("o-aaaaaaaaaaaa");
	});

	it("says so when nothing matches", async () => {
		render(await Orders(search("zzz")));
		expect(screen.getByText(t.noOrdersMatch)).toBeInTheDocument();
		expect(screen.queryByText("o-aaaaaaaaaaaa")).toBeNull();
	});

	it("shows no empty-state line without a query", async () => {
		render(await Orders(search("")));
		expect(screen.getAllByRole("row")).toHaveLength(3);
		expect(screen.queryByText(t.noOrdersMatch)).toBeNull();
	});

	it("treats metacharacters as text and echoes them escaped", async () => {
		const q = "<script>alert(1)</script>'; DROP TABLE orders;--";
		const { container } = render(await Orders(search([q, "second"])));
		expect(container.querySelector("script")).toBeNull();
		expect(screen.getByRole("searchbox", { name: t.searchOrders })).toHaveValue(
			q,
		);
		expect(screen.getByText(t.noOrdersMatch)).toBeInTheDocument();
	});

	it("reset filters links to the unfiltered list", async () => {
		render(await Orders(search("hades")));
		expect(screen.getByRole("link", { name: t.resetFilters })).toHaveAttribute(
			"href",
			"/en/account/orders",
		);
	});
});

describe("keys from checkout", () => {
	const key = (over: Partial<OwnedKey>): OwnedKey => ({
		id: "k-aaaaaaaaaaaa",
		productName: "Hades",
		vendor: "PixelVault",
		unitCents: 999,
		state: "unrevealed",
		refundCents: 979,
		refundTo: "wallet",
		refundOwed: false,
		code: "",
		imageKey: null,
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
				discountCents: 0,
				discountCode: "",
				feeCents: 0,
				totalCents: 1499,
				createdAt: "2026-12-02T10:00:00.000Z",
				paidAt: null,
				declineReason: null,
				paymentIntentId: "",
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
		expect(rows).toHaveLength(3);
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
});

describe("account accessibility", () => {
	it("sidebar and orders page have no axe violations", async () => {
		pathname = "/en/account/orders";
		const { container } = render(
			await Layout({
				params: Promise.resolve({ lang: "en" }),
				children: await Orders(params),
			} as never),
		);
		// jsdom computes no colours; Lighthouse checks contrast.
		await expectNoAxeViolations(container, { disable: ["color-contrast"] });
	});
});
