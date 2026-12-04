import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompleteFlow } from "@/components/checkout/CompleteFlow";
import en from "@/i18n/dictionaries/en.json";
import type { OrderView } from "@/lib/orders/backend";

// The backend decides ownership; this stands in for GetOrder.
let visible: OrderView | null = null;
vi.mock("@/lib/orders/backend", () => ({
	viewableOrder: async (id: string) => (visible?.id === id ? visible : null),
}));
vi.mock("@/components/checkout/HoldRefresher", () => ({
	HoldRefresher: () => null,
}));
vi.mock("@/app/actions/pay", () => ({ resolveProvider: vi.fn() }));
vi.mock("@/app/actions/keys", () => ({
	revealKey: vi.fn(),
	returnKey: vi.fn(),
}));
let session: { id: string; email: string; name: string } | null = null;
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session }));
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

const make = (status: OrderView["status"]): OrderView => ({
	id: "o-abcdefabcdef",
	status,
	method: "paypal",
	email: "g@example.com",
	subtotalCents: 1000,
	feeCents: 85,
	totalCents: 1085,
	createdAt: "2026-12-02T10:00:00.000Z",
	items: [{ slug: "a", name: "Hades", vendor: "s", qty: 1, unitCents: 1000 }],
	keys: [
		{
			id: "k1",
			productName: "Hades",
			vendor: "s",
			unitCents: 1000,
			state: "unrevealed",
			code: "",
		},
	],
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
		visible = null;
	});

	it("redirects unknown, foreign and incomplete orders", async () => {
		await expect(complete("o-nope00nope00")).rejects.toThrow(
			"REDIRECT /en/checkout",
		);
		visible = make("incomplete");
		await expect(complete(visible.id)).rejects.toThrow("REDIRECT /en/checkout");
	});

	it("a visible fulfilled order shows the flow", async () => {
		visible = make("fulfilled");
		render(await complete(visible.id));
		expect(screen.getByText(c.waiting)).toBeInTheDocument();
		expect(screen.getByRole("link", { name: c.ticket })).toHaveAttribute(
			"href",
			"/en/account/tickets",
		);
	});

	it("provider page: only a visible incomplete order", async () => {
		await expect(provider("o-abcdefabcdef")).rejects.toThrow(
			"REDIRECT /en/checkout",
		);
		visible = make("incomplete");
		render(await provider(visible.id));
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

	it("shows the order's key cards after the check", async () => {
		render(
			<CompleteFlow lang="en" labels={c}>
				<p>KEY CARDS</p>
			</CompleteFlow>,
		);
		expect(screen.queryByText("KEY CARDS")).toBeNull();
		await act(() => vi.advanceTimersByTimeAsync(2000));
		await act(() => vi.advanceTimersByTimeAsync(2000));
		await userEvent.click(screen.getByRole("checkbox", { name: c.verify }));
		await act(() => vi.advanceTimersByTimeAsync(2000));
		expect(screen.getByText("KEY CARDS")).toBeInTheDocument();
	});
});

describe("mock past orders", () => {
	afterEach(() => {
		session = null;
	});

	it("replays the key flow for a signed-in user's mock order, revealed", async () => {
		const { mockKeys } = await import("@/lib/account/mock");
		session = { id: "user-test_user", email: "a@b.lt", name: "test_user" };
		const page = await complete(mockKeys[0].orderId);
		render(page);
		expect(
			screen.getByText(c.order.replace("{id}", mockKeys[0].orderId)),
		).toBeInTheDocument();
	});

	it("redirects a guest away from a mock order", async () => {
		const { mockKeys } = await import("@/lib/account/mock");
		await expect(complete(mockKeys[0].orderId)).rejects.toThrow(
			"REDIRECT /en/checkout",
		);
	});
});
