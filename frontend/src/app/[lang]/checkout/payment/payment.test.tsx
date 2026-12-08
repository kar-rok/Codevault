import {
	act,
	cleanup,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import type { PricedCart } from "@/lib/cart/price";
import { expectNoAxeViolations } from "../../../../../test/axe";
import { pricedCart, pricedLine } from "../../../../../test/cart-fixtures";

let cart: PricedCart = pricedCart();
vi.mock("@/lib/cart/current", () => ({ currentCart: async () => cart }));
vi.mock("@/app/actions/cart", () => ({
	updateQty: vi.fn(),
	removeFromCart: vi.fn(),
}));
const startStripePayment = vi.fn();
vi.mock("@/app/actions/pay", () => ({
	payOrder: vi.fn(),
	payWithWallet: vi.fn(),
	startStripePayment,
}));
let short: { slug: string; vendor: string; available: number }[] = [];
let session: { id: string; email: string; name: string } | null = null;
let stripeKeys: { publishableKey: string } | null = null;
let balance: number | null = null;
const jar = new Map<string, string>();
const holdCart = vi.fn(async () => ({ holdId: "h-aaaaaaaaaaaa", short }));
vi.mock("@/lib/orders/backend", () => ({ HOLD_COOKIE: "cv_hold", holdCart }));
vi.mock("@/lib/cart", () => ({
	getCart: async () =>
		cart.lines.map(({ slug, vendor, qty }) => ({ slug, vendor, qty })),
}));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session }));
vi.mock("@/lib/stripe/client", () => ({ stripeConfig: () => stripeKeys }));
vi.mock("@/lib/checkout/wallet-balance", () => ({
	walletBalanceCents: async () => balance,
}));
// Stripe.js loads from js.stripe.com; these stand in for it in jsdom.
const elementsOptions = vi.fn();
const stripeJs = {
	confirmPayment: vi.fn(async () => ({
		error: { message: "Your card was declined." },
	})),
};
const elements = { submit: vi.fn(async () => ({})) };
vi.mock("@stripe/stripe-js", () => ({ loadStripe: vi.fn(async () => ({})) }));
vi.mock("@stripe/react-stripe-js", () => ({
	Elements: ({
		children,
		options,
	}: {
		children: ReactNode;
		options: unknown;
	}) => {
		elementsOptions(options);
		return children;
	},
	PaymentElement: () => <div>Stripe Payment Element</div>,
	useStripe: () => stripeJs,
	useElements: () => elements,
}));
vi.mock("next/headers", () => ({
	cookies: async () => ({
		get: (n: string) => (jar.has(n) ? { value: jar.get(n) } : undefined),
		set: (n: string, v: string) => jar.set(n, v),
	}),
}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({
	redirect: (to: string) => {
		throw new Error(`REDIRECT ${to}`);
	},
}));

const { default: PaymentPage } = await import("./page");
const p = en.checkout.payment;
const show = async (error?: string) =>
	render(
		await PaymentPage({
			params: Promise.resolve({ lang: "en" }),
			searchParams: Promise.resolve(error ? { error } : {}),
		} as never),
	);
const cont = () => screen.getByRole("button", { name: p.continue });
const radio = (name: RegExp) => screen.getByRole("radio", { name });
const signIn = () => {
	session = { id: "user-u", email: "u@example.com", name: "u" };
};

describe("payment page", () => {
	beforeEach(() => {
		cart = pricedCart([pricedLine()]);
		short = [];
		session = null;
		stripeKeys = null;
		balance = null;
		jar.clear();
		startStripePayment.mockReset();
		stripeJs.confirmPayment.mockClear();
		elements.submit.mockClear();
		elementsOptions.mockClear();
	});

	it("empty or unavailable cart redirects to the cart", async () => {
		cart = pricedCart();
		await expect(show()).rejects.toThrow("REDIRECT /en/checkout");
		cart = pricedCart([pricedLine({ available: false, lineCents: 0 })]);
		await expect(show()).rejects.toThrow("REDIRECT /en/checkout");
	});

	it("carries a one-time nonce", async () => {
		const { container } = await show();
		expect(
			container.querySelector('input[name="nonce"]')?.getAttribute("value"),
		).toMatch(/^[\w-]{16,}$/);
	});

	it("holds the cart on load and remembers the hold", async () => {
		await show();
		await waitFor(() => expect(jar.get("cv_hold")).toBe("h-aaaaaaaaaaaa"));
		expect(holdCart).toHaveBeenCalledWith([
			{ slug: "elden-ring", vendor: "PixelVault", qty: 1 },
		]);
	});

	it("short stock shows per line and keeps Continue disabled", async () => {
		cart = pricedCart([pricedLine({ qty: 3 }), pricedLine({ slug: "hades" })]);
		short = [
			{ slug: "elden-ring", vendor: "PixelVault", available: 1 },
			{ slug: "hades", vendor: "PixelVault", available: 0 },
		];
		await show();
		expect(
			await screen.findByText("Only 1 left from PixelVault"),
		).toBeInTheDocument();
		expect(screen.getByText(p.outOfStock)).toBeInTheDocument();
		await userEvent.type(screen.getByLabelText(p.email), "g@example.com");
		await userEvent.click(radio(/SEB/));
		expect(cont()).toBeDisabled();
	});

	it("guests must give an email; accounts don't see the field", async () => {
		await show();
		await userEvent.click(radio(/SEB/));
		expect(cont()).toBeDisabled();
		await userEvent.type(screen.getByLabelText(p.email), "g@example.com");
		await waitFor(() => expect(cont()).toBeEnabled());
		cleanup();
		signIn();
		await show();
		expect(screen.queryByLabelText(p.email)).toBeNull();
		await userEvent.click(radio(/SEB/));
		await waitFor(() => expect(cont()).toBeEnabled());
	});

	it("guests see Stripe and the three test banks, no wallet and no removed methods", async () => {
		await show();
		const names = screen
			.getAllByRole("radio")
			.map((r) => r.closest("label")?.textContent ?? "");
		expect(names).toHaveLength(4);
		expect(names[0]).toContain("Card & more (Stripe)");
		for (const bank of ["Swedbank", "SEB", "Luminor"]) {
			expect(names.some((n) => n.includes(`${bank} (test bank)`))).toBe(true);
		}
		expect(screen.queryByText(/Codevault Wallet|Crypto|PayPal/)).toBeNull();
		expect(screen.getByText("--")).toBeInTheDocument();
		expect(
			screen.getByText("Payment collected on behalf of PixelVault"),
		).toBeInTheDocument();
		expect(cont()).toBeDisabled();
	});

	it("the wallet shows the real balance and is disabled when short", async () => {
		signIn();
		balance = 999;
		await show();
		expect(radio(/Codevault Wallet/)).toBeDisabled();
		expect(screen.getByText("Balance: €9.99")).toBeInTheDocument();
		cleanup();
		balance = 1000;
		await show();
		expect(radio(/Codevault Wallet/)).toBeEnabled();
		await userEvent.click(radio(/Codevault Wallet/));
		await waitFor(() => expect(cont()).toBeEnabled());
		const summary = screen.getByRole("region", { name: en.checkout.summary });
		expect(within(summary).getByText("€0.00")).toBeInTheDocument();
	});

	it("without Stripe keys the card is the mock card and needs all four fields", async () => {
		signIn();
		await show();
		expect(screen.getByText(p.stripeMock)).toBeInTheDocument();
		await userEvent.click(radio(/Card & more/));
		expect(cont()).toBeDisabled();
		await userEvent.type(
			screen.getByLabelText(p.cardNumber),
			"4242 4242 4242 4242",
		);
		await userEvent.type(screen.getByLabelText(p.cardName), "Test User");
		await userEvent.type(screen.getByLabelText(p.cardExp), "12/30");
		expect(cont()).toBeDisabled();
		await userEvent.type(screen.getByLabelText(p.cardCvc), "123");
		expect(cont()).toBeEnabled();
		expect(screen.getByText(p.secure)).toBeInTheDocument();
	});

	it("with Stripe keys the card is the Payment Element, confirmed after the server starts the payment", async () => {
		stripeKeys = { publishableKey: "pk_test_page" };
		signIn();
		startStripePayment.mockResolvedValue({
			ok: true,
			clientSecret: "pi_1_secret_2",
			orderId: "o-abcdefabcdef",
		});
		await show();
		expect(screen.queryByText(p.stripeMock)).toBeNull();
		await userEvent.click(radio(/Card & more/));
		expect(screen.getByText("Stripe Payment Element")).toBeInTheDocument();
		expect(screen.queryByLabelText(p.cardNumber)).toBeNull();
		expect(elementsOptions).toHaveBeenLastCalledWith(
			expect.objectContaining({
				mode: "payment",
				amount: 1070,
				currency: "eur",
			}),
		);
		await waitFor(() => expect(cont()).toBeEnabled());
		await userEvent.click(cont());
		await waitFor(() => expect(stripeJs.confirmPayment).toHaveBeenCalled());
		expect(startStripePayment).toHaveBeenCalledTimes(1);
		expect(stripeJs.confirmPayment).toHaveBeenCalledWith({
			elements,
			clientSecret: "pi_1_secret_2",
			confirmParams: {
				return_url: `${window.location.origin}/en/checkout/complete/o-abcdefabcdef`,
			},
		});
		// A decline shows Stripe's message inline; the retry reuses the same intent.
		expect(
			await screen.findByText("Your card was declined."),
		).toBeInTheDocument();
		await userEvent.click(cont());
		await waitFor(() =>
			expect(stripeJs.confirmPayment).toHaveBeenCalledTimes(2),
		);
		expect(startStripePayment).toHaveBeenCalledTimes(1);
	});

	it("pressing pay shows its pending state until the server answers", async () => {
		stripeKeys = { publishableKey: "pk_test_page" };
		signIn();
		let started: (v: unknown) => void = () => {};
		startStripePayment.mockImplementation(
			() => new Promise((resolve) => (started = resolve)),
		);
		await show();
		await userEvent.click(radio(/Card & more/));
		await waitFor(() => expect(cont()).toBeEnabled());
		await userEvent.click(cont());
		const busy = await screen.findByRole("button", { name: p.processing });
		expect(busy).toBeDisabled();
		expect(busy).toHaveAttribute("aria-busy", "true");
		await act(async () =>
			started({ ok: true, clientSecret: "pi_1_secret_2", orderId: "o-1" }),
		);
		expect(
			await screen.findByText("Your card was declined."),
		).toBeInTheDocument();
		expect(cont()).toBeEnabled();
	});

	it("the mock card's Continue shows pending while the form submits", async () => {
		signIn();
		const { payOrder } = await import("@/app/actions/pay");
		vi.mocked(payOrder).mockImplementationOnce(() => new Promise(() => {}));
		await show();
		await userEvent.click(radio(/Card & more/));
		await userEvent.type(
			screen.getByLabelText(p.cardNumber),
			"4242 4242 4242 4242",
		);
		await userEvent.type(screen.getByLabelText(p.cardName), "Test User");
		await userEvent.type(screen.getByLabelText(p.cardExp), "12/30");
		await userEvent.type(screen.getByLabelText(p.cardCvc), "123");
		await userEvent.click(cont());
		expect(
			await screen.findByRole("button", { name: p.processing }),
		).toBeDisabled();
	});

	it("bank fee updates the total", async () => {
		signIn();
		await show();
		await userEvent.click(radio(/SEB/));
		await waitFor(() => expect(cont()).toBeEnabled());
		const summary = screen.getByRole("region", { name: en.checkout.summary });
		expect(within(summary).getByText("€0.49")).toBeInTheDocument();
		expect(within(summary).getByText("€10.49")).toBeInTheDocument();
	});

	it("multiple vendors wording", async () => {
		cart = pricedCart([pricedLine(), pricedLine({ vendor: "B" })]);
		await show();
		expect(
			screen.getByText("Payment collected on behalf of multiple sellers"),
		).toBeInTheDocument();
	});

	it.each([
		["card", p.errorCard],
		["declined", p.errorDeclined],
		["stock", p.errorStock],
		["balance", p.errorBalance],
	])("error=%s shows a dismissible box", async (error, title) => {
		await show(error);
		const alert = screen.getByRole("alert");
		expect(alert).toHaveTextContent(title);
		await userEvent.click(
			within(alert).getByRole("button", { name: p.dismiss }),
		);
		expect(screen.queryByRole("alert")).toBeNull();
	});
});

describe("payment panels", () => {
	it("methods, items and summary sit on panels", async () => {
		cart = pricedCart([pricedLine()]);
		session = null;
		await show();
		for (const name of [p.title, p.orderSummary, en.checkout.summary]) {
			const heading =
				screen.queryByRole("heading", { name }) ??
				screen.getByRole("group", { name });
			expect(heading.closest(".panel")).not.toBeNull();
		}
	});
});

describe("payment summary lines", () => {
	it("keep their quantity and remove buttons without nesting forms", async () => {
		cart = pricedCart([pricedLine()]);
		session = null;
		const { container } = await show();
		// A form inside the payment form is invalid HTML and breaks hydration.
		expect(container.querySelectorAll("form form")).toHaveLength(0);
		const c = en.checkout;
		for (const name of [c.increase, c.remove]) {
			// Plain buttons: they must not submit the payment form.
			expect(screen.getByRole("button", { name })).toHaveAttribute(
				"type",
				"button",
			);
		}
	});
});

describe("payment page accessibility", () => {
	it("has no axe violations in the method list and email field", async () => {
		cart = pricedCart([pricedLine()]);
		session = null;
		const { container } = await show();
		expect(screen.getByLabelText(p.email)).toBeInTheDocument();
		// jsdom computes no colours; Lighthouse checks contrast.
		await expectNoAxeViolations(container, { disable: ["color-contrast"] });
	});
});
