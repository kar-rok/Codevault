import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";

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
const { default: Connected } = await import("./settings/connected-apps/page");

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

	it("renders nav with current page marked", async () => {
		render(await layout());
		const nav = screen.getByRole("navigation", { name: en.account.nav.label });
		expect(within(nav).getAllByRole("link")).toHaveLength(6);
		expect(
			within(nav).getByRole("link", { name: en.account.nav.orders }),
		).toHaveAttribute("aria-current", "page");
		expect(
			within(nav).getByRole("link", { name: en.account.nav.overview }),
		).not.toHaveAttribute("aria-current");
		expect(screen.getByText("child")).toBeInTheDocument();
	});

	it("pages redirect on their own when the session is gone", async () => {
		session = null;
		await expect(Orders(params)).rejects.toThrow("REDIRECT /en/login?next=");
	});

	it("overview greets the user", async () => {
		render(await Overview(params));
		expect(
			screen.getByRole("heading", { name: /test_user/ }),
		).toBeInTheDocument();
		expect(screen.getByText(/a@b\.lt/)).toBeInTheDocument();
	});

	it("orders and keys show empty states", async () => {
		render(await Orders(params));
		expect(screen.getByText(en.account.ordersEmpty)).toBeInTheDocument();
		render(await Keys(params));
		expect(screen.getByText(en.account.keysEmpty)).toBeInTheDocument();
	});

	it("connected apps offer disabled Connect", async () => {
		render(await Connected(params));
		for (const p of ["Google", "Discord", "Steam", "Apple"]) {
			expect(
				screen.getByRole("button", { name: `${en.account.connect} ${p}` }),
			).toBeDisabled();
		}
	});
});
