import {
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import type { ProductView } from "@/lib/catalog/types";
import { SearchInline, SearchOverlay, SearchProvider } from "./Search";
import { RECENT_KEY } from "./useRecentSearches";

const push = vi.fn();
let pathname = "/en";
vi.mock("next/navigation", () => ({
	useRouter: () => ({ push }),
	usePathname: () => pathname,
}));

const elden: ProductView = {
	slug: "elden-ring-pc-steam-key-global",
	name: "Elden Ring",
	type: "digital_key",
	platform: "steam",
	imageKey: null,
	original: "€59.99",
	final: "€29.99",
	discountPercent: 50,
	regionLabel: "Global",
	compatible: true,
};

let results: ProductView[] = [];
const fetchMock = vi.fn(async () => Response.json({ results }));

const savedRecent = () => JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");

beforeEach(() => {
	localStorage.setItem(RECENT_KEY, JSON.stringify(["Payday 3"]));
	results = [elden];
	pathname = "/en";
	push.mockReset();
	fetchMock.mockClear();
	vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

// Inline field and overlay trigger are both mounted for these tests; in the
// browser the measured slot width (`compact`) picks one.
const ui = (compact?: boolean) => (
	<SearchProvider
		labels={en.search}
		platforms={en.platforms}
		lang="en"
		compact={compact}
	>
		<SearchInline />
		<SearchOverlay />
	</SearchProvider>
);
const setup = () => render(ui());
const openOverlay = () =>
	userEvent.click(screen.getByRole("button", { name: en.search.open }));
const dialog = () => screen.getByRole("dialog");
const dropdown = () => within(screen.getByTestId("search-dropdown"));
const inline = () =>
	screen.getByRole("combobox", { name: en.search.inlinePlaceholder });

describe("Search", () => {
	it("is closed by default", () => {
		setup();
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(screen.queryByTestId("search-dropdown")).toBeNull();
	});

	it("focusing the inline field opens dropdown and dimmed backdrop", async () => {
		setup();
		await userEvent.click(
			screen.getByRole("combobox", { name: en.search.inlinePlaceholder }),
		);
		const dropdown = screen.getByTestId("search-dropdown");
		expect(within(dropdown).getByText(en.search.trending)).toBeInTheDocument();
		expect(screen.getByTestId("search-backdrop")).toBeInTheDocument();
	});

	it("compact hides the inline field; wide hides the icon", () => {
		const { rerender } = render(ui(true));
		expect(screen.queryByRole("combobox")).toBeNull();
		expect(
			screen.getByRole("button", { name: en.search.open }),
		).toBeInTheDocument();
		rerender(ui(false));
		expect(
			screen.getByRole("combobox", { name: en.search.inlinePlaceholder }),
		).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: en.search.open })).toBeNull();
	});

	it("keeps search open and query when switching to compact", async () => {
		const { rerender } = render(ui(false));
		await userEvent.type(
			screen.getByRole("combobox", { name: en.search.inlinePlaceholder }),
			"gta",
		);
		rerender(ui(true));
		expect(within(dialog()).getByRole("searchbox")).toHaveValue("gta");
	});

	it("backdrop click closes", async () => {
		setup();
		await userEvent.click(
			screen.getByRole("combobox", { name: en.search.inlinePlaceholder }),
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

	it("shows suggestions, not results, under 3 characters", async () => {
		setup();
		await userEvent.type(inline(), "el");
		const dropdown = screen.getByTestId("search-dropdown");
		expect(within(dropdown).getByText(en.search.trending)).toBeInTheDocument();
		await new Promise((r) => setTimeout(r, 400));
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("shows live results with platform, price and product link", async () => {
		setup();
		await userEvent.type(inline(), "elden");
		const link = await dropdown().findByRole("link", { name: /Elden Ring/ });
		expect(link).toHaveAttribute("href", "/en/elden-ring-pc-steam-key-global");
		expect(within(link).getByText(/Steam/)).toBeInTheDocument();
		expect(within(link).getByText("€29.99")).toBeInTheDocument();
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("says when nothing matches", async () => {
		results = [];
		setup();
		await userEvent.type(inline(), "zzzzqq");
		expect(
			await dropdown().findByText(en.search.noResults),
		).toBeInTheDocument();
	});

	it("says when search fails", async () => {
		fetchMock.mockImplementationOnce(async () =>
			Response.json({ error: "x" }, { status: 502 }),
		);
		setup();
		await userEvent.type(inline(), "elden");
		expect(await dropdown().findByText(en.search.error)).toBeInTheDocument();
	});

	it("links to all results", async () => {
		setup();
		await userEvent.type(inline(), "elden ring");
		expect(
			await dropdown().findByRole("link", { name: en.search.seeAll }),
		).toHaveAttribute("href", "/en/all?text=elden%20ring");
	});

	it("Enter opens the results page", async () => {
		setup();
		await userEvent.type(inline(), "  elden ring {Enter}");
		expect(push).toHaveBeenCalledWith("/en/all?text=elden%20ring");
		expect(screen.queryByTestId("search-dropdown")).toBeNull();
	});

	it("Enter in the overlay opens the results page", async () => {
		render(ui(true));
		await openOverlay();
		await userEvent.type(within(dialog()).getByRole("searchbox"), "gta{Enter}");
		expect(push).toHaveBeenCalledWith("/en/all?text=gta");
	});

	it("Enter on an empty field does nothing", async () => {
		setup();
		await userEvent.type(inline(), "   {Enter}");
		expect(push).not.toHaveBeenCalled();
	});

	it("trending searches link to the results page", async () => {
		setup();
		await userEvent.click(inline());
		expect(dropdown().getByRole("link", { name: "minecraft" })).toHaveAttribute(
			"href",
			"/en/all?text=minecraft",
		);
	});

	it("shows no recent searches for a new visitor", async () => {
		localStorage.clear();
		render(ui(true));
		await openOverlay();
		expect(within(dialog()).queryByText(en.search.recent)).toBeNull();
	});

	it("remembers a search submitted with Enter", async () => {
		setup();
		await userEvent.type(inline(), "elden ring{Enter}");
		expect(savedRecent()).toEqual(["elden ring", "Payday 3"]);
	});

	it("remembers the query when a result is picked", async () => {
		setup();
		await userEvent.type(inline(), "eldn");
		await userEvent.click(
			await dropdown().findByRole("link", { name: /Elden Ring/ }),
		);
		expect(savedRecent()).toEqual(["eldn", "Payday 3"]);
	});

	it("remembers the query when opening all results", async () => {
		setup();
		await userEvent.type(inline(), "elden");
		await userEvent.click(
			await dropdown().findByRole("link", { name: en.search.seeAll }),
		);
		expect(savedRecent()).toEqual(["elden", "Payday 3"]);
	});

	it("exposes the field as a combobox with a live status", async () => {
		setup();
		const box = screen.getByRole("combobox", {
			name: en.search.inlinePlaceholder,
		});
		expect(box).toHaveAttribute("aria-expanded", "false");
		await userEvent.type(box, "zzzzqq");
		expect(box).toHaveAttribute("aria-expanded", "true");
		const panel = document.getElementById(
			box.getAttribute("aria-controls") ?? "",
		);
		expect(panel).not.toBeNull();
		const status = within(panel as HTMLElement).getByRole("status");
		results = [];
		await waitFor(() => expect(status).toHaveTextContent(en.search.noResults));
	});

	it("shows recent searches as typed", async () => {
		render(ui(true));
		await openOverlay();
		expect(
			within(dialog()).getByRole("link", { name: "Payday 3" }),
		).not.toHaveClass("uppercase");
	});

	it("keeps the searched text in the field after Enter", async () => {
		setup();
		await userEvent.type(inline(), " elden ring {Enter}");
		expect(screen.queryByTestId("search-dropdown")).toBeNull();
		expect(inline()).toHaveValue("elden ring");
	});

	it("clears the field when a result is opened", async () => {
		setup();
		await userEvent.type(inline(), "eldn");
		await userEvent.click(
			await dropdown().findByRole("link", { name: /Elden Ring/ }),
		);
		expect(inline()).toHaveValue("");
	});

	it("clears the field when leaving the results page for a product", async () => {
		pathname = "/en";
		const { rerender } = setup();
		await userEvent.type(inline(), "elden{Enter}");
		pathname = "/en/all";
		rerender(ui());
		expect(inline()).toHaveValue("elden");
		pathname = "/en/elden-ring-pc-steam-key-global";
		rerender(ui());
		expect(inline()).toHaveValue("");
	});

	it("puts a picked suggestion in the field", async () => {
		setup();
		await userEvent.click(inline());
		await userEvent.click(dropdown().getByRole("link", { name: "minecraft" }));
		expect(inline()).toHaveValue("minecraft");
	});
});
