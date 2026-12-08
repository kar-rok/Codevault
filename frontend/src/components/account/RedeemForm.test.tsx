import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";

const redeemAction = vi.fn();
vi.mock("@/app/actions/account", () => ({ redeemAction }));

const { RedeemForm } = await import("./RedeemForm");
const t = en.account;

const submit = (code: string) => {
	fireEvent.change(screen.getByLabelText(t.redeemCode), {
		target: { value: code },
	});
	fireEvent.click(screen.getByRole("button", { name: t.apply }));
};

beforeEach(() => vi.clearAllMocks());

describe("RedeemForm", () => {
	it("shows the credit and new balance", async () => {
		redeemAction.mockResolvedValue({
			ok: true,
			creditedCents: 500,
			balanceCents: 2500,
		});
		render(<RedeemForm t={t} />);
		submit("CODEVAULT-5");
		expect(await screen.findByRole("status")).toHaveTextContent(
			"€5.00 added. Your balance is now €25.00.",
		);
		expect(redeemAction.mock.calls[0][1].get("code")).toBe("CODEVAULT-5");
	});

	it.each([
		["invalid", t.redeemInvalid],
		["limited", t.redeemLimited],
		["failed", t.actionFailed],
	])("%s shows its message", async (error, text) => {
		redeemAction.mockResolvedValue({ ok: false, error });
		render(<RedeemForm t={t} />);
		submit("NOPE");
		expect(await screen.findByRole("alert")).toHaveTextContent(text);
	});
});
