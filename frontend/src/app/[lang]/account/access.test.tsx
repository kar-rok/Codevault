import { Code, ConnectError } from "@connectrpc/connect";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Every backend call fails loudly unless a test stubs it: a page that reads
// data before its guard shows up as "backend called", not as a redirect.
const calls = vi.hoisted(() => new Map<string, (...a: unknown[]) => unknown>());
const client = () =>
	new Proxy(
		{},
		{
			get: (_, method: string) => (req: unknown) => {
				const stub = calls.get(method);
				if (!stub) throw new Error(`backend called: ${method}`);
				return stub(req);
			},
		},
	);
vi.mock("@/lib/grpc/client", () => ({
	ordersClient: client,
	walletClient: client,
	supportClient: client,
	authStoreClient: client,
	catalogClient: client,
}));

let session: { id: string; email: string; name: string; demo: boolean } | null;
let pathname = "/en/account";
vi.mock("@/lib/auth/session", () => ({
	getSession: async () => session,
	currentSession: async () =>
		session && {
			user: { ...session, image: null, twoFactorEnabled: false },
			session: { id: "s1", token: "t" },
		},
	sessionToken: async () => (session ? "t" : null),
}));
let jar: Record<string, string> = {};
vi.mock("next/headers", () => ({
	headers: async () => new Headers({ "x-pathname": pathname }),
	cookies: async () => ({
		get: (name: string) =>
			name in jar ? { name, value: jar[name] } : undefined,
	}),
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

type Page = (props: never) => Promise<unknown>;
const modules = import.meta.glob<{ default: Page }>("./**/page.tsx");
const TICKET = "tkt-abcdefghijkl";
const ORDER = "o-abcdefghijkl";

// "./tickets/[id]/page.tsx" → "/en/account/tickets/tkt-…"
const urlOf = (file: string) =>
	`/en/account${file
		.slice(1, -"/page.tsx".length)
		.replace("[id]", TICKET)
		.replace("[orderId]", ORDER)}`;

const props = (orderId = ORDER) =>
	({
		params: Promise.resolve({ lang: "en", id: TICKET, orderId }),
		searchParams: Promise.resolve({}),
	}) as never;

beforeEach(() => {
	calls.clear();
	session = null;
	jar = {};
});

describe("account access", () => {
	it("covers every account page", () => {
		expect(Object.keys(modules).length).toBeGreaterThanOrEqual(15);
		expect(modules["./orders/[orderId]/page.tsx"]).toBeDefined();
	});

	it("redirects every account page to login with next when signed out", async () => {
		for (const [file, load] of Object.entries(modules)) {
			const url = urlOf(file);
			pathname = url;
			const page = (await load()).default;
			// Bonus only forwards to cashback, which guards itself.
			const want =
				file === "./balance/bonus/page.tsx"
					? "REDIRECT /en/account/balance/cashback"
					: `REDIRECT /en/login?next=${encodeURIComponent(url)}`;
			await expect(page(props()), file).rejects.toThrow(want);
		}
	});

	it("ticket of another user renders notFound", async () => {
		session = { id: "u-me", email: "a@b.lt", name: "Me", demo: false };
		// The backend answers NotFound for a ticket the session user doesn't own.
		calls.set("getTicket", () => {
			throw new ConnectError("not found", Code.NotFound);
		});
		const page = (await modules["./tickets/[id]/page.tsx"]()).default;
		await expect(page(props())).rejects.toThrow("NEXT_NOT_FOUND");
	});

	const orderPage = async () =>
		(await modules["./orders/[orderId]/page.tsx"]()).default;

	it("order of another user or unknown id renders notFound", async () => {
		session = { id: "u-me", email: "a@b.lt", name: "Me", demo: false };
		calls.set("getOrder", () => {
			throw new ConnectError("not found", Code.NotFound);
		});
		await expect((await orderPage())(props())).rejects.toThrow(
			"NEXT_NOT_FOUND",
		);
	});

	it("malformed order id renders notFound without asking the backend", async () => {
		session = { id: "u-me", email: "a@b.lt", name: "Me", demo: false };
		for (const id of ["x", "o-ABCDEFGHIJKL", "o-abc'--", "../keys"]) {
			await expect((await orderPage())(props(id)), id).rejects.toThrow(
				"NEXT_NOT_FOUND",
			);
		}
	});

	it("account order ignores the last-order cookie", async () => {
		session = { id: "u-me", email: "a@b.lt", name: "Me", demo: false };
		// A guest order of someone else, left in this browser.
		jar = { cv_last_order: ORDER };
		const owners: unknown[] = [];
		calls.set("getOrder", (req) => {
			owners.push((req as { owner: unknown }).owner);
			throw new ConnectError("not found", Code.NotFound);
		});
		await expect((await orderPage())(props())).rejects.toThrow(
			"NEXT_NOT_FOUND",
		);
		expect(owners).toEqual([{ orderId: "", token: "" }]);
	});
});
