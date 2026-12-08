import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import type { TxView } from "@/lib/account/wallet";
import { expectNoAxeViolations } from "../../../../test/axe";

const t = en.account;
let session: { id: string; email: string; name: string; demo: boolean } | null;
vi.mock("@/lib/auth/session", () => ({
	getSession: async () => session,
	currentSession: async () => session && { user: { ...session, image: null } },
}));
vi.mock("next/headers", () => ({
	headers: async () => new Headers({ "x-pathname": "/en/account/x" }),
}));
vi.mock("next/navigation", () => ({
	useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
	useSearchParams: () => new URLSearchParams(),
	notFound: () => {
		throw new Error("NEXT_NOT_FOUND");
	},
	redirect: (to: string) => {
		throw new Error(`REDIRECT ${to}`);
	},
}));
vi.mock("@/app/actions/account", () => ({
	updateNameAction: vi.fn(),
	redeemAction: vi.fn(),
	createTicketAction: vi.fn(),
	replyTicketAction: vi.fn(),
	closeTicketAction: vi.fn(),
}));
vi.mock("@/lib/assets/avatar", () => ({ uploadAvatar: vi.fn() }));

const row = (
	id: string,
	kind: TxView["kind"],
	amountCents: number,
): TxView => ({
	id,
	kind,
	amountCents,
	orderId: kind === "cashback" ? "o-abc" : "",
	createdAt: "2026-12-07T10:00:00.000Z",
});
const wallet = vi.hoisted(() => ({
	getBalance: vi.fn(),
	listTransactions: vi.fn(),
	allTransactions: vi.fn(),
}));
vi.mock("@/lib/account/wallet", async (orig) => ({
	...(await orig<typeof import("@/lib/account/wallet")>()),
	...wallet,
}));
const support = vi.hoisted(() => ({
	listTickets: vi.fn(),
	getTicket: vi.fn(),
}));
vi.mock("@/lib/account/support", () => support);

const pages = {
	balance: (await import("./balance/page")).default,
	transactions: (await import("./balance/transactions/page")).default,
	cashback: (await import("./balance/cashback/page")).default,
	bonus: (await import("./balance/bonus/page")).default,
	redeem: (await import("./balance/redeem/page")).default,
	tickets: (await import("./tickets/page")).default,
	ticket: (await import("./tickets/[id]/page")).default,
	settings: (await import("./settings/page")).default,
};
const { GET: exportCsv } = await import("./balance/transactions/export/route");

const props = (search: Record<string, string> = {}, id = "tkt-abcdefghijkl") =>
	({
		params: Promise.resolve({ lang: "en", id }),
		searchParams: Promise.resolve(search),
	}) as never;

const TICKET = {
	id: "tkt-abcdefghijkl",
	subject: "Key does not work",
	status: "answered" as const,
	createdAt: "2026-12-07T10:00:00.000Z",
	updatedAt: "2026-12-07T10:00:01.000Z",
};

beforeEach(() => {
	vi.clearAllMocks();
	session = { id: "u1", email: "a@b.lt", name: "Ann", demo: false };
	wallet.getBalance.mockResolvedValue({
		balanceCents: 2000,
		cashbackCents: 40,
	});
	wallet.listTransactions.mockResolvedValue({
		rows: [row("wtx-1", "redeem", 2000), row("wtx-2", "cashback", 40)],
		nextCursor: "",
	});
	support.listTickets.mockResolvedValue([TICKET]);
	support.getTicket.mockResolvedValue({
		ticket: TICKET,
		messages: [
			{
				author: "user",
				body: "<script>alert(1)</script>",
				createdAt: TICKET.createdAt,
			},
			{ author: "support", body: "Thanks!", createdAt: TICKET.updatedAt },
		],
	});
});

describe("account panel", () => {
	it.each(Object.keys(pages) as (keyof typeof pages)[])(
		"%s redirects signed-out users to login",
		async (name) => {
			session = null;
			await expect(pages[name](props())).rejects.toThrow(
				name === "bonus"
					? "REDIRECT /en/account/balance/cashback"
					: "REDIRECT /en/login?next=",
			);
		},
	);

	it("balance shows the formatted balance and cashback", async () => {
		render(await pages.balance(props()));
		expect(screen.getAllByText("€20.00").length).toBeGreaterThan(0);
		expect(screen.getByText("€0.40")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: t.nav.redeem })).toHaveAttribute(
			"href",
			"/en/account/balance/redeem",
		);
	});

	it("transactions filter by kind and page by cursor", async () => {
		wallet.listTransactions.mockResolvedValue({
			rows: [row("wtx-2", "cashback", 40)],
			nextCursor: "next_1",
		});
		render(await pages.transactions(props({ kind: "cashback", cursor: "c0" })));
		expect(wallet.listTransactions).toHaveBeenCalledWith("cashback", "c0");
		expect(screen.getByRole("combobox")).toHaveValue("cashback");
		expect(screen.getByRole("link", { name: t.older })).toHaveAttribute(
			"href",
			"/en/account/balance/transactions?kind=cashback&cursor=next_1",
		);
		expect(screen.getByRole("link", { name: t.newer })).toHaveAttribute(
			"href",
			"/en/account/balance/transactions?kind=cashback",
		);
		expect(screen.getByRole("link", { name: t.exportCsv })).toHaveAttribute(
			"href",
			"/en/account/balance/transactions/export?kind=cashback",
		);
		expect(screen.getByText("+€0.40")).toBeInTheDocument();
	});

	it("an unknown kind lists everything", async () => {
		render(await pages.transactions(props({ kind: "x' OR 1=1--" })));
		expect(wallet.listTransactions).toHaveBeenCalledWith(undefined, undefined);
		expect(screen.queryByRole("link", { name: t.older })).toBeNull();
	});

	it("cashback shows the total and its rows", async () => {
		wallet.listTransactions.mockResolvedValue({
			rows: [row("wtx-2", "cashback", 40)],
			nextCursor: "",
		});
		render(await pages.cashback(props()));
		expect(wallet.listTransactions).toHaveBeenCalledWith("cashback");
		expect(screen.getByText("€0.40")).toBeInTheDocument();
		expect(screen.getByText("o-abc")).toBeInTheDocument();
	});

	it("bonus redirects to cashback", async () => {
		await expect(pages.bonus(props())).rejects.toThrow(
			"REDIRECT /en/account/balance/cashback",
		);
	});

	it("redeem renders the code form", async () => {
		render(await pages.redeem(props()));
		expect(screen.getByLabelText(t.redeemCode)).toBeInTheDocument();
		expect(screen.getByRole("button", { name: t.apply })).toBeEnabled();
	});

	it("tickets list links each thread and offers a new one", async () => {
		render(await pages.tickets(props()));
		expect(
			screen.getByRole("link", { name: new RegExp(TICKET.subject) }),
		).toHaveAttribute("href", `/en/account/tickets/${TICKET.id}`);
		expect(screen.getByText(t.ticketStatus.answered)).toBeInTheDocument();
		expect(screen.getByLabelText(t.subject)).toBeInTheDocument();
	});

	it("no tickets says so", async () => {
		support.listTickets.mockResolvedValue([]);
		render(await pages.tickets(props()));
		expect(screen.getByText(t.noTickets)).toBeInTheDocument();
	});

	it("a thread renders bodies as text, with reply and close", async () => {
		const { container } = render(await pages.ticket(props()));
		expect(container.querySelector("script")).toBeNull();
		expect(screen.getByText("<script>alert(1)</script>")).toBeInTheDocument();
		const items = screen.getAllByRole("listitem");
		expect(within(items[1]).getByText(t.supportTeam)).toBeInTheDocument();
		expect(screen.getByLabelText(t.reply)).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: t.closeTicket }),
		).toBeInTheDocument();
	});

	it("a closed thread has no reply form", async () => {
		support.getTicket.mockResolvedValue({
			ticket: { ...TICKET, status: "closed" },
			messages: [],
		});
		render(await pages.ticket(props()));
		expect(screen.getByText(t.ticketClosed)).toBeInTheDocument();
		expect(screen.queryByLabelText(t.reply)).toBeNull();
	});

	it("an unknown ticket is not found", async () => {
		support.getTicket.mockResolvedValue(null);
		await expect(pages.ticket(props({}, "tkt-zzzzzzzzzzzz"))).rejects.toThrow(
			"NEXT_NOT_FOUND",
		);
	});

	it("settings edits the name and shows the avatar upload", async () => {
		render(await pages.settings(props()));
		expect(screen.getByLabelText(t.displayName)).toHaveValue("Ann");
		expect(screen.getByLabelText(t.avatarUpload)).toBeInTheDocument();
	});
});

describe("transactions export", () => {
	const get = (q = "") =>
		exportCsv(
			new Request(
				`http://localhost/en/account/balance/transactions/export${q}`,
			),
		);

	it("streams CSV with a header and guards formulas", async () => {
		wallet.allTransactions.mockImplementation(async function* () {
			yield { ...row("wtx-1", "purchase", -1999), orderId: '=HYPERLINK("x")' };
			yield row("wtx-2", "cashback", 40);
		});
		const res = await get("?kind=purchase");
		expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
		expect(wallet.allTransactions).toHaveBeenCalledWith("purchase");
		expect(await res.text()).toBe(
			"date,kind,amount,order\r\n" +
				`2026-12-07T10:00:00.000Z,purchase,-19.99,"'=HYPERLINK(""x"")"\r\n` +
				"2026-12-07T10:00:00.000Z,cashback,0.40,o-abc\r\n",
		);
	});

	it("transactions export answers 401 signed out", async () => {
		session = null;
		expect((await get()).status).toBe(401);
		expect(wallet.allTransactions).not.toHaveBeenCalled();
	});
});

describe("account panel accessibility", () => {
	it.each(["balance", "settings", "tickets", "ticket"] as const)(
		"%s has no axe violations",
		async (name) => {
			const { container } = render(await pages[name](props()));
			// jsdom computes no colours; Lighthouse checks contrast.
			await expectNoAxeViolations(container, {
				disable: ["color-contrast"],
			});
		},
	);
});
