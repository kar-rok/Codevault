import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { SearchInline, SearchOverlay, SearchProvider } from "./Search";

// Inline field and overlay trigger are both mounted for these tests; in the
// browser the measured slot width (`compact`) picks one.
const ui = (compact?: boolean) => (
	<SearchProvider labels={en.search} compact={compact}>
		<SearchInline />
		<SearchOverlay />
	</SearchProvider>
);
const setup = () => render(ui());
const openOverlay = () =>
	userEvent.click(screen.getByRole("button", { name: en.search.open }));
const dialog = () => screen.getByRole("dialog");

describe("Search", () => {
	it("is closed by default", () => {
		setup();
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(screen.queryByTestId("search-dropdown")).toBeNull();
	});

	it("focusing the inline field opens dropdown and dimmed backdrop", async () => {
		setup();
		await userEvent.click(
			screen.getByRole("searchbox", { name: en.search.inlinePlaceholder }),
		);
		const dropdown = screen.getByTestId("search-dropdown");
		expect(within(dropdown).getByText(en.search.trending)).toBeInTheDocument();
		expect(screen.getByTestId("search-backdrop")).toBeInTheDocument();
	});

	it("compact hides the inline field; wide hides the icon", () => {
		const { rerender } = render(ui(true));
		expect(screen.queryByRole("searchbox")).toBeNull();
		expect(
			screen.getByRole("button", { name: en.search.open }),
		).toBeInTheDocument();
		rerender(ui(false));
		expect(
			screen.getByRole("searchbox", { name: en.search.inlinePlaceholder }),
		).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: en.search.open })).toBeNull();
	});

	it("keeps search open and query when switching to compact", async () => {
		const { rerender } = render(ui(false));
		await userEvent.type(
			screen.getByRole("searchbox", { name: en.search.inlinePlaceholder }),
			"gta",
		);
		rerender(ui(true));
		expect(within(dialog()).getByRole("searchbox")).toHaveValue("gta");
	});

	it("backdrop click closes", async () => {
		setup();
		await userEvent.click(
			screen.getByRole("searchbox", { name: en.search.inlinePlaceholder }),
		);
		await userEvent.click(screen.getByTestId("search-backdrop"));
		expect(screen.queryByTestId("search-dropdown")).toBeNull();
	});

	it("overlay opens with recent and trending", async () => {
		render(ui(true));
		await openOverlay();
		expect(within(dialog()).getByText("Payday 3")).toBeInTheDocument();
		expect(within(dialog()).getByText("minecraft")).toBeInTheDocument();
	});

	it("removes a recent search everywhere", async () => {
		render(ui(true));
		await openOverlay();
		await userEvent.click(
			within(dialog()).getByRole("button", {
				name: `${en.search.removeRecent}: Payday 3`,
			}),
		);
		expect(screen.queryByText("Payday 3")).toBeNull();
	});

	it("closes with back and Escape, returning focus", async () => {
		render(ui(true));
		const trigger = screen.getByRole("button", { name: en.search.open });
		await openOverlay();
		await userEvent.click(screen.getByRole("button", { name: en.search.back }));
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(trigger).toHaveFocus();
		await openOverlay();
		fireEvent.keyDown(document, { key: "Escape" });
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("X clears typed text, then closes when empty", async () => {
		render(ui(true));
		await openOverlay();
		const input = within(dialog()).getByRole("searchbox");
		await userEvent.type(input, "gta");
		await userEvent.click(
			screen.getByRole("button", { name: en.search.clear }),
		);
		expect(input).toHaveValue("");
		await userEvent.click(
			screen.getByRole("button", { name: en.search.clear }),
		);
		expect(screen.queryByRole("dialog")).toBeNull();
	});
});
