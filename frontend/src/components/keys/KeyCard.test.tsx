import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import type { KeyView } from "@/lib/orders/backend";
import { expectNoAxeViolations } from "../../../test/axe";

const actions = { revealKey: vi.fn(), returnKey: vi.fn() };
vi.mock("@/app/actions/keys", () => actions);

const { KeyCard } = await import("./KeyCard");
const k = en.keys;

const view = (over: Partial<KeyView> = {}): KeyView => ({
	id: "k1",
	productName: "Hades",
	vendor: "Steam",
	unitCents: 1049,
	state: "unrevealed",
	code: "",
	refundCents: 1028,
	refundTo: "wallet",
	refundOwed: false,
	...over,
});
const card = (v: KeyView, owner = {}) =>
	render(<KeyCard keyView={v} owner={owner} lang="en" labels={k} />);

describe("KeyCard", () => {
	beforeEach(() => vi.clearAllMocks());

	it("ready: title, warning, both buttons, no code in the DOM", () => {
		card(view({ code: "SECRET" }));
		expect(screen.getByText(k.title)).toBeInTheDocument();
		expect(screen.getByText(k.warning)).toBeInTheDocument();
		expect(screen.getByRole("button", { name: k.reveal })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: k.return })).toBeInTheDocument();
		expect(document.body.textContent).not.toContain("SECRET");
	});

	it("reveal shows the code, copy and ticket link, drops Return", async () => {
		actions.revealKey.mockResolvedValue(
			view({ state: "revealed", code: "AAAA-BBBB" }),
		);
		card(view(), { token: "tok" });
		await userEvent.click(screen.getByRole("button", { name: k.reveal }));
		expect(await screen.findByText("AAAA-BBBB")).toBeInTheDocument();
		expect(actions.revealKey).toHaveBeenCalledWith("k1", { token: "tok" });
		expect(screen.getByRole("button", { name: k.copy })).toBeInTheDocument();
		expect(screen.getByRole("link", { name: k.ticket })).toHaveAttribute(
			"href",
			"/en/account/tickets",
		);
		expect(screen.queryByRole("button", { name: k.return })).toBeNull();
		expect(screen.queryByRole("button", { name: k.reveal })).toBeNull();
	});

	it("cover animates over 1000ms and respects reduced motion", async () => {
		actions.revealKey.mockResolvedValue(
			view({ state: "revealed", code: "AAAA" }),
		);
		card(view());
		await userEvent.click(screen.getByRole("button", { name: k.reveal }));
		await screen.findByText("AAAA");
		const cover = screen.getByTestId("key-cover");
		expect(cover).toHaveClass("duration-1000", "motion-reduce:transition-none");
	});

	it("the painted cover is the same node through reveal and leaves on transitionend", async () => {
		actions.revealKey.mockResolvedValue(
			view({ state: "revealed", code: "AAAA" }),
		);
		card(view());
		const before = screen.getByTestId("key-cover");
		await userEvent.click(screen.getByRole("button", { name: k.reveal }));
		await screen.findByText("AAAA");
		expect(screen.getByTestId("key-cover")).toBe(before);
		fireEvent.transitionEnd(before);
		expect(screen.queryByTestId("key-cover")).toBeNull();
		expect(screen.getByText("AAAA")).toBeInTheDocument();
	});

	it("return confirms first, then shows the refund", async () => {
		actions.returnKey.mockResolvedValue(view({ state: "refunded" }));
		card(view());
		await userEvent.click(screen.getByRole("button", { name: k.return }));
		expect(actions.returnKey).not.toHaveBeenCalled();
		await userEvent.click(screen.getByRole("button", { name: k.confirm }));
		expect(
			await screen.findByText("Returned · €10.28 to wallet"),
		).toBeInTheDocument();
		expect(actions.returnKey).toHaveBeenCalledWith("k1", {});
		expect(screen.queryByRole("button", { name: k.reveal })).toBeNull();
	});

	it("the dialog says what a return gives back", async () => {
		const cases: [Partial<KeyView>, string, string][] = [
			[
				{ refundCents: 1028, refundTo: "wallet" },
				"€10.28 goes back to your wallet and you will not get the key.",
				k.confirm,
			],
			[
				{ refundCents: 1049, refundTo: "card" },
				"€10.49 goes back to the card you paid with and you will not get the key.",
				k.confirm,
			],
			[{ refundCents: 0, refundTo: "none" }, k.confirmNone, k.confirmReturn],
		];
		for (const [over, text, button] of cases) {
			const { unmount } = card(view(over));
			await userEvent.click(screen.getByRole("button", { name: k.return }));
			expect(screen.getByRole("dialog")).toHaveTextContent(text);
			expect(screen.getByRole("button", { name: button })).toBeInTheDocument();
			unmount();
		}
	});

	it("returned keys say where the money went", () => {
		const cases: [Partial<KeyView>, string][] = [
			[{ refundCents: 1049, refundTo: "card" }, "Returned · €10.49 to card"],
			[{ refundCents: 0, refundTo: "none" }, "Returned"],
		];
		for (const [over, text] of cases) {
			const { unmount } = card(view({ state: "refunded", ...over }));
			expect(screen.getByText(text, { exact: true })).toBeInTheDocument();
			unmount();
		}
	});

	it("an owed card refund shows pending and retries the return", async () => {
		const owed = view({
			state: "refunded",
			refundCents: 1049,
			refundTo: "card",
			refundOwed: true,
		});
		actions.returnKey.mockResolvedValue({ ...owed, refundOwed: false });
		card(owed, { token: "tok" });
		expect(
			screen.getByText("Returned · card refund of €10.49 pending"),
		).toBeInTheDocument();
		await userEvent.click(screen.getByRole("button", { name: k.retryRefund }));
		expect(actions.returnKey).toHaveBeenCalledWith("k1", { token: "tok" });
		expect(
			await screen.findByText("Returned · €10.49 to card"),
		).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: k.retryRefund })).toBeNull();
	});

	it("a return whose card refund failed shows pending", async () => {
		const owed = view({
			state: "refunded",
			refundCents: 1049,
			refundTo: "card",
			refundOwed: true,
		});
		actions.returnKey.mockResolvedValue({ error: "refundPending", key: owed });
		card(view({ refundCents: 1049, refundTo: "card" }));
		await userEvent.click(screen.getByRole("button", { name: k.return }));
		await userEvent.click(screen.getByRole("button", { name: k.confirm }));
		expect(
			await screen.findByText("Returned · card refund of €10.49 pending"),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: k.retryRefund }),
		).toBeInTheDocument();
	});

	it("cancelling the confirm does nothing", async () => {
		card(view());
		await userEvent.click(screen.getByRole("button", { name: k.return }));
		await userEvent.click(screen.getByRole("button", { name: k.cancel }));
		expect(actions.returnKey).not.toHaveBeenCalled();
		expect(screen.getByRole("button", { name: k.reveal })).toBeInTheDocument();
	});

	it("conflict shows the refetched current state", async () => {
		actions.revealKey.mockResolvedValue({
			error: "conflict",
			key: view({ state: "refunded" }),
		});
		card(view());
		await userEvent.click(screen.getByRole("button", { name: k.reveal }));
		expect(
			await screen.findByText("Returned · €10.28 to wallet"),
		).toBeInTheDocument();
	});

	it("starts returned or revealed from server state", () => {
		const { unmount } = card(view({ state: "refunded" }));
		expect(screen.getByText("Returned · €10.28 to wallet")).toBeInTheDocument();
		unmount();
		card(view({ state: "revealed", code: "ZZZ" }));
		expect(screen.getByText("ZZZ")).toBeInTheDocument();
	});
});

describe("KeyCard accessibility", () => {
	it("has no axe violations with the return dialog open", async () => {
		const { container } = card(view());
		await userEvent.click(screen.getByRole("button", { name: k.return }));
		expect(screen.getByRole("dialog")).toBeInTheDocument();
		// jsdom computes no colours; Lighthouse checks contrast.
		await expectNoAxeViolations(container, { disable: ["color-contrast"] });
	});
});
