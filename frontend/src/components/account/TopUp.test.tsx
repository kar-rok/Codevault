import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";

const { startTopUp, confirmTopUp, stripeJs, elementsOptions } = vi.hoisted(
	() => ({
		startTopUp: vi.fn(),
		confirmTopUp: vi.fn(),
		stripeJs: {
			confirmPayment: vi.fn(async () => ({
				error: { message: "Your card was declined." },
			})),
		},
		elementsOptions: vi.fn(),
	}),
);
let query = new URLSearchParams();
vi.mock("next/navigation", () => ({ useSearchParams: () => query }));
vi.mock("@/app/actions/top-up", () => ({ startTopUp, confirmTopUp }));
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
	useElements: () => ({}),
}));

const { TopUp } = await import("./TopUp");
const t = en.account.topUpPanel;

beforeEach(() => {
	query = new URLSearchParams();
	startTopUp.mockReset();
	confirmTopUp.mockReset();
	stripeJs.confirmPayment.mockClear();
	elementsOptions.mockClear();
});

describe("TopUp", () => {
	it("offers the four amounts and starts a payment for the picked one", async () => {
		startTopUp.mockResolvedValue({
			ok: true,
			clientSecret: "pi_t_secret_1",
			publishableKey: "pk_test_top",
		});
		render(<TopUp lang="en" labels={t} />);
		const amounts = screen.getAllByRole("radio").map((r) => r.closest("label"));
		expect(amounts.map((a) => a?.textContent)).toEqual([
			"€5.00",
			"€10.00",
			"€25.00",
			"€50.00",
		]);
		await userEvent.click(screen.getByRole("radio", { name: "€25.00" }));
		await userEvent.click(screen.getByRole("button", { name: t.continue }));
		await screen.findByText("Stripe Payment Element");
		const form: FormData = startTopUp.mock.calls[0][0];
		expect(form.get("cents")).toBe("2500");
		expect(elementsOptions).toHaveBeenLastCalledWith(
			expect.objectContaining({ clientSecret: "pi_t_secret_1" }),
		);
		await userEvent.click(
			screen.getByRole("button", { name: t.pay.replace("{amount}", "€25.00") }),
		);
		await waitFor(() =>
			expect(stripeJs.confirmPayment).toHaveBeenCalledWith(
				expect.objectContaining({
					confirmParams: {
						return_url: `${window.location.origin}/en/account/balance`,
					},
				}),
			),
		);
		expect(
			await screen.findByText("Your card was declined."),
		).toBeInTheDocument();
	});

	it("without Stripe says top-ups are unavailable", async () => {
		startTopUp.mockResolvedValue({ ok: false, error: "unavailable" });
		render(<TopUp lang="en" labels={t} />);
		await userEvent.click(screen.getByRole("radio", { name: "€5.00" }));
		await userEvent.click(screen.getByRole("button", { name: t.continue }));
		expect(await screen.findByText(t.unavailable)).toBeInTheDocument();
	});

	it("a succeeded return credits the top-up and shows the new balance", async () => {
		query = new URLSearchParams({
			payment_intent: "pi_back",
			redirect_status: "succeeded",
		});
		confirmTopUp.mockResolvedValue({ status: "credited", balanceCents: 3500 });
		render(<TopUp lang="en" labels={t} />);
		expect(await screen.findByText(t.credited)).toBeInTheDocument();
		expect(
			screen.getByText(t.newBalance.replace("{amount}", "€35.00")),
		).toBeInTheDocument();
		expect(confirmTopUp).toHaveBeenCalledExactlyOnceWith("pi_back");
	});

	it("a processing return shows Top-up processing", async () => {
		query = new URLSearchParams({
			payment_intent: "pi_back",
			redirect_status: "processing",
		});
		confirmTopUp.mockResolvedValue({ status: "pending", balanceCents: null });
		render(<TopUp lang="en" labels={t} />);
		expect(await screen.findByText("Top-up processing")).toBeInTheDocument();
	});

	it("a failed return shows the failure without crediting", async () => {
		query = new URLSearchParams({
			payment_intent: "pi_back",
			redirect_status: "failed",
		});
		render(<TopUp lang="en" labels={t} />);
		expect(await screen.findByText(t.failed)).toBeInTheDocument();
		expect(confirmTopUp).not.toHaveBeenCalled();
	});
});
