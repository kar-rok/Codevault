import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import type { KeyView } from "@/lib/orders/backend";

const actions = { revealKey: vi.fn(), returnKey: vi.fn() };
vi.mock("@/app/actions/keys", () => actions);

const { KeyCard } = await import("./KeyCard");
const k = en.keys;

const view = (over: Partial<KeyView> = {}): KeyView => ({
	id: "k1",
	productName: "Hades",
	vendor: "Steam",
	unitCents: 1250,
	state: "unrevealed",
	code: "",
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
			"/en/account/support",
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
			await screen.findByText("Returned · €12.50 refunded"),
		).toBeInTheDocument();
		expect(actions.returnKey).toHaveBeenCalledWith("k1", {});
		expect(screen.queryByRole("button", { name: k.reveal })).toBeNull();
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
			await screen.findByText("Returned · €12.50 refunded"),
		).toBeInTheDocument();
	});

	it("starts returned or revealed from server state", () => {
		const { unmount } = card(view({ state: "refunded" }));
		expect(screen.getByText("Returned · €12.50 refunded")).toBeInTheDocument();
		unmount();
		card(view({ state: "revealed", code: "ZZZ" }));
		expect(screen.getByText("ZZZ")).toBeInTheDocument();
	});
});
