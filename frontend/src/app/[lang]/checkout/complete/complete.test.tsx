import { act, cleanup, render, screen } from "@testing-library/react";
import { useEffect, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompleteFlow } from "@/components/checkout/CompleteFlow";
import en from "@/i18n/dictionaries/en.json";
import { signHuman } from "@/lib/checkout/human";
import type { OrderView } from "@/lib/orders/backend";
import { expectNoAxeViolations } from "../../../../../test/axe";

// The backend decides ownership; this stands in for GetOrder.
let visible: OrderView | null = null;
vi.mock("@/lib/orders/backend", () => ({
	viewableOrder: async (id: string) => (visible?.id === id ? visible : null),
}));
vi.mock("@/components/checkout/HoldRefresher", () => ({
	HoldRefresher: () => null,
}));
const { finishCheckout, settleStripe, refresh } = vi.hoisted(() => ({
	finishCheckout: vi.fn(),
	settleStripe: vi.fn(),
	refresh: vi.fn(),
}));
vi.mock("@/app/actions/pay", () => ({
	resolveProvider: vi.fn(),
	finishCheckout,
}));
vi.mock("@/lib/stripe/settle", () => ({ settleStripe }));
const verifyHuman = vi.hoisted(() => vi.fn());
vi.mock("@/app/actions/human", () => ({ verifyHuman }));
let humanCookie: string | undefined;
vi.mock("next/headers", () => ({
	cookies: async () => ({
		get: (name: string) =>
			name === "cv_human" && humanCookie ? { value: humanCookie } : undefined,
	}),
}));
// Like next/script with the script already loaded (see LoginForm.test).
vi.mock("next/script", () => ({
	default: ({ onReady }: { onReady?: () => void }) => {
		const called = useRef(false);
		useEffect(() => {
			if (called.current) return;
			called.current = true;
			onReady?.();
		}, [onReady]);
		return null;
	},
}));
// Fake Turnstile: keeps the callback so a test can solve the challenge.
let solve: ((token: string) => void) | undefined;
const turnstile = {
	render: vi.fn(
		(_el: HTMLElement, opts: { callback?: (token: string) => void }) => {
			solve = opts.callback;
			return "widget";
		},
	),
	reset: vi.fn(),
	remove: vi.fn(),
};
window.turnstile = turnstile;
vi.mock("@/app/actions/keys", () => ({
	revealKey: vi.fn(),
	returnKey: vi.fn(),
}));
let session: { id: string; email: string; name: string } | null = null;
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({
	useRouter: () => ({ refresh }),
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

const make = (
	status: OrderView["status"],
	over: Partial<OrderView> = {},
): OrderView => ({
	id: "o-abcdefabcdef",
	status,
	method: "bank-seb",
	paymentIntentId: "",
	email: "g@example.com",
	subtotalCents: 1000,
	discountCents: 0,
	discountCode: "",
	feeCents: 85,
	totalCents: 1085,
	createdAt: "2026-12-02T10:00:00.000Z",
	paidAt: null,
	declineReason: null,
	items: [
		{
			slug: "a",
			name: "Hades",
			vendor: "s",
			qty: 1,
			unitCents: 1000,
			imageKey: null,
		},
	],
	keys: [
		{
			id: "k1",
			productName: "Hades",
			vendor: "s",
			unitCents: 1000,
			state: "unrevealed",
			code: "",
			refundCents: 0,
			refundTo: "none",
			refundOwed: false,
			imageKey: null,
		},
	],
	...over,
});
const complete = (orderId: string, query: Record<string, string> = {}) =>
	Complete({
		params: Promise.resolve({ lang: "en", orderId }),
		searchParams: Promise.resolve(query),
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

	it("complete page never renders a foreign order", async () => {
		// Someone else's fulfilled order: GetOrder answers NotFound for this caller.
		const foreign = make("fulfilled", { id: "o-auditother01" });
		visible = make("fulfilled");
		for (const who of [null, { id: "u-me", email: "a@b.lt", name: "Me" }]) {
			session = who;
			await expect(complete(foreign.id)).rejects.toThrow(
				/^REDIRECT \/en\/checkout$/,
			);
		}
		session = null;
	});

	it("a visible fulfilled order shows the flow and finishes the checkout", async () => {
		visible = make("fulfilled");
		render(await complete(visible.id));
		expect(screen.getByText(c.waiting)).toBeInTheDocument();
		expect(screen.getByRole("link", { name: c.ticket })).toHaveAttribute(
			"href",
			"/en/account/tickets",
		);
		expect(finishCheckout).toHaveBeenCalledWith(visible.id);
		expect(screen.getByText(c.waiting).closest(".panel")).not.toBeNull();
		expect(
			screen.getByRole("link", { name: c.ticket }).closest(".panel"),
		).not.toBeNull();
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

describe("complete page after Stripe", () => {
	const stripeOrder = (status: OrderView["status"]) =>
		make(status, { method: "stripe", paymentIntentId: "pi_page" });

	beforeEach(() => {
		settleStripe.mockReset();
		refresh.mockReset();
	});

	it("succeeded with the order still incomplete settles and shows the keys", async () => {
		visible = stripeOrder("incomplete");
		settleStripe.mockImplementation(async () => {
			visible = stripeOrder("fulfilled");
			return "fulfilled";
		});
		render(await complete("o-abcdefabcdef", { redirect_status: "succeeded" }));
		expect(settleStripe).toHaveBeenCalledExactlyOnceWith("pi_page");
		expect(screen.getByText(c.waiting)).toBeInTheDocument();
	});

	it("processing shows the pending state, which refreshes every 3 s", async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		visible = stripeOrder("incomplete");
		settleStripe.mockResolvedValue("pending");
		render(await complete("o-abcdefabcdef", { redirect_status: "processing" }));
		expect(screen.getByText(c.pending)).toBeInTheDocument();
		await act(() => vi.advanceTimersByTimeAsync(3100));
		expect(refresh).toHaveBeenCalledTimes(1);
		for (let i = 0; i < 25; i++) {
			await act(() => vi.advanceTimersByTimeAsync(3000));
		}
		expect(refresh).toHaveBeenCalledTimes(20);
		expect(screen.getByText(c.pendingSlow)).toBeInTheDocument();
		vi.useRealTimers();
	});

	it("failed goes back to the payment page with the card error", async () => {
		visible = stripeOrder("incomplete");
		await expect(
			complete("o-abcdefabcdef", { redirect_status: "failed" }),
		).rejects.toThrow("REDIRECT /en/checkout/payment?error=card");
		settleStripe.mockResolvedValue("failed");
		await expect(complete("o-abcdefabcdef")).rejects.toThrow(
			"REDIRECT /en/checkout/payment?error=card",
		);
	});

	it("refunded explains the keys couldn't be reserved", async () => {
		visible = stripeOrder("incomplete");
		settleStripe.mockResolvedValue("refunded");
		render(await complete("o-abcdefabcdef", { redirect_status: "succeeded" }));
		expect(screen.getByText(c.refunded)).toBeInTheDocument();
		cleanup();
		visible = stripeOrder("paid_unfulfilled");
		render(await complete("o-abcdefabcdef"));
		expect(screen.getByText(c.refunded)).toBeInTheDocument();
	});

	it("a backend error reads as pending, so the page tries again", async () => {
		visible = stripeOrder("incomplete");
		settleStripe.mockRejectedValue(new Error("backend down"));
		vi.spyOn(console, "error").mockImplementation(() => {});
		render(await complete("o-abcdefabcdef", { redirect_status: "succeeded" }));
		expect(screen.getByText(c.pending)).toBeInTheDocument();
	});
});

// Each loader schedules the next one after it renders.
const pastLoaders = async () => {
	await act(() => vi.advanceTimersByTimeAsync(2000));
	await act(() => vi.advanceTimersByTimeAsync(2000));
};

describe("complete page human check", () => {
	beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
	afterEach(() => {
		vi.useRealTimers();
		humanCookie = undefined;
	});

	const secret = () =>
		make("fulfilled", {
			keys: [
				{
					id: "k-secret000001",
					productName: "Secret Game",
					vendor: "s",
					unitCents: 1000,
					state: "revealed",
					code: "SECRT-CODE1-XXXXX",
					refundCents: 0,
					refundTo: "none",
					refundOwed: false,
					imageKey: null,
				},
			],
		});

	it("renders no key data before the check", async () => {
		visible = secret();
		const { container } = render(await complete(visible.id));
		await pastLoaders();
		expect(screen.getByText(c.human)).toBeInTheDocument();
		for (const leak of ["k-secret000001", "Secret Game", "SECRT-CODE1"]) {
			expect(container.innerHTML).not.toContain(leak);
		}
	});

	it("refuses a cookie for another order", async () => {
		visible = secret();
		humanCookie = signHuman("o-auditother01");
		const { container } = render(await complete(visible.id));
		await pastLoaders();
		expect(container.innerHTML).not.toContain("Secret Game");
	});

	it("renders keys with a valid cookie", async () => {
		visible = secret();
		humanCookie = signHuman(visible.id);
		render(await complete(visible.id));
		await pastLoaders();
		expect(screen.getByText(c.ready)).toBeInTheDocument();
		expect(screen.getByText("Secret Game")).toBeInTheDocument();
	});
});

describe("CompleteFlow", () => {
	beforeEach(() => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		verifyHuman.mockReset();
		refresh.mockReset();
		turnstile.render.mockClear();
		solve = undefined;
	});
	afterEach(() => vi.useRealTimers());

	const flow = (verified: boolean, children?: React.ReactNode) => (
		<CompleteFlow
			lang="en"
			labels={c}
			orderId="o-abcdefabcdef"
			siteKey="site-key"
			verified={verified}
		>
			{children}
		</CompleteFlow>
	);

	it("walks loaders → Turnstile → ready", async () => {
		verifyHuman.mockResolvedValue({ ok: true });
		const { rerender } = render(flow(false));
		expect(screen.getByText(c.waiting)).toBeInTheDocument();
		await act(() => vi.advanceTimersByTimeAsync(2000));
		expect(screen.getByText(c.arranging)).toBeInTheDocument();
		expect(screen.getByText(c.arrangingText)).toBeInTheDocument();
		await act(() => vi.advanceTimersByTimeAsync(2000));
		expect(screen.getByText(c.human)).toBeInTheDocument();
		expect(turnstile.render.mock.calls.at(-1)?.[1]).toMatchObject({
			sitekey: "site-key",
		});
		await act(async () => solve?.("cf-token"));
		expect(verifyHuman).toHaveBeenCalledWith("o-abcdefabcdef", "cf-token");
		// verifyHuman refreshes the page itself: no second round trip.
		expect(refresh).not.toHaveBeenCalled();
		expect(screen.getByText(c.verifying)).toBeInTheDocument();
		// The refreshed page brings the key cards and the verified flag.
		rerender(flow(true, <p>KEY CARDS</p>));
		expect(screen.getByText(c.ready)).toBeInTheDocument();
		expect(screen.getByText("KEY CARDS")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: c.keys })).toHaveAttribute(
			"href",
			"/en/account/keys",
		);
	});

	it("a refused check says so and offers a new challenge", async () => {
		verifyHuman.mockResolvedValue({ ok: false });
		render(flow(false));
		await pastLoaders();
		const renders = turnstile.render.mock.calls.length;
		await act(async () => solve?.("bad-token"));
		expect(screen.getByRole("alert")).toHaveTextContent(c.verifyFailed);
		expect(refresh).not.toHaveBeenCalled();
		expect(turnstile.render.mock.calls.length).toBeGreaterThan(renders);
	});

	it("a verified visitor skips the check", async () => {
		render(flow(true, <p>KEY CARDS</p>));
		await pastLoaders();
		expect(screen.getByText("KEY CARDS")).toBeInTheDocument();
		expect(screen.queryByText(c.human)).toBeNull();
	});

	it("the human check has no axe violations", async () => {
		const { container } = render(flow(false));
		await pastLoaders();
		await expectNoAxeViolations(container, { disable: ["color-contrast"] });
	});
});

describe("orders the visitor cannot view", () => {
	afterEach(() => {
		session = null;
	});

	it("redirects to the cart even when signed in", async () => {
		visible = null;
		session = { id: "user-test_user", email: "a@b.lt", name: "test_user" };
		await expect(complete("o-8f3k2d")).rejects.toThrow(
			/^REDIRECT \/en\/checkout$/,
		);
		await expect(complete("o-abcdefabcdef")).rejects.toThrow(
			/^REDIRECT \/en\/checkout$/,
		);
	});
});
