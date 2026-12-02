import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompleteFlow } from "@/components/checkout/CompleteFlow";
import en from "@/i18n/dictionaries/en.json";
import { createOrder, type Order } from "@/lib/orders/store";

let session: { username: string; email: string } | null = null;
const jar = new Map<string, string>();
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session }));
vi.mock("next/headers", () => ({
	cookies: async () => ({
		get: (n: string) => (jar.has(n) ? { value: jar.get(n) } : undefined),
	}),
}));
vi.mock("@/app/actions/pay", () => ({ resolveProvider: vi.fn() }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({
	redirect: (to: string) => {
		throw new Error(`REDIRECT ${to}`);
	},
	notFound: () => {
		throw new Error("NOT_FOUND");
	},
}));

const { default: Complete } = await import("./[orderId]/page");
const { default: Provider } = await import("../provider/page");
const c = en.checkout.complete;

const make = (owner: string | null, status: Order["status"]) =>
	createOrder({
		owner,
		lines: [{ slug: "a", seller: "s", name: "Hades", qty: 1, unitCents: 1000 }],
		subtotalCents: 1000,
		feeCents: 85,
		totalCents: 1085,
		method: "paypal",
		status,
	});
const complete = (orderId: string) =>
	Complete({
		params: Promise.resolve({ lang: "en", orderId }),
	} as never);
const provider = (order: string) =>
	Provider({
		params: Promise.resolve({ lang: "en" }),
		searchParams: Promise.resolve({ order }),
	} as never);

describe("complete page access", () => {
	beforeEach(() => {
		(globalThis as { __cvOrders?: unknown }).__cvOrders = undefined;
		session = null;
		jar.clear();
	});

	it("redirects unknown, foreign and incomplete orders", async () => {
		await expect(complete("o-nope00")).rejects.toThrow("REDIRECT /en/checkout");
		const other = make("someone", "fulfilled");
		session = { username: "me", email: "m@x" };
		await expect(complete(other.id)).rejects.toThrow("REDIRECT /en/checkout");
		const guest = make(null, "incomplete");
		session = null;
		jar.set("cv_last_order", guest.id);
		await expect(complete(guest.id)).rejects.toThrow("REDIRECT /en/checkout");
	});

	it("guest with the last-order cookie sees it", async () => {
		const o = make(null, "fulfilled");
		jar.set("cv_last_order", o.id);
		render(await complete(o.id));
		expect(screen.getByText(c.waiting)).toBeInTheDocument();
		expect(screen.getByRole("link", { name: c.ticket })).toHaveAttribute(
			"href",
			"/en/account/tickets",
		);
	});

	it("provider page: only the payer's incomplete order", async () => {
		const o = make(null, "incomplete");
		await expect(provider(o.id)).rejects.toThrow("REDIRECT /en/checkout");
		jar.set("cv_last_order", o.id);
		render(await provider(o.id));
		expect(screen.getByText(en.checkout.provider.title)).toBeInTheDocument();
		expect(screen.getByText("€10.85")).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: en.checkout.provider.approve }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: en.checkout.provider.decline }),
		).toBeInTheDocument();
	});
});

describe("CompleteFlow", () => {
	beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
	afterEach(() => vi.useRealTimers());

	it("walks loaders → human check → ready", async () => {
		render(<CompleteFlow lang="en" labels={c} />);
		expect(screen.getByText(c.waiting)).toBeInTheDocument();
		await act(() => vi.advanceTimersByTimeAsync(2000));
		expect(screen.getByText(c.arranging)).toBeInTheDocument();
		expect(screen.getByText(c.arrangingText)).toBeInTheDocument();
		await act(() => vi.advanceTimersByTimeAsync(2000));
		expect(screen.getByText(c.human)).toBeInTheDocument();
		await userEvent.click(screen.getByRole("checkbox", { name: c.verify }));
		expect(screen.getByText(c.verifying)).toBeInTheDocument();
		await act(() => vi.advanceTimersByTimeAsync(2000));
		expect(screen.getByText(c.ready)).toBeInTheDocument();
		expect(screen.getByRole("link", { name: c.keys })).toHaveAttribute(
			"href",
			"/en/account/keys",
		);
	});
});
