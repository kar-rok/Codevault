import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SearchInline, SearchProvider } from "@/components/search/Search";
import en from "@/i18n/dictionaries/en.json";
import { HeaderModeProvider } from "./HeaderMode";

vi.mock("next/navigation", () => ({
	useRouter: () => ({ push: vi.fn() }),
	usePathname: () => "/en",
}));

// A wide header whose search slot easily fits the placeholder probe: the fit
// logic alone would pick the desktop layout.
beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1200);
	vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(200);
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	delete document.documentElement.dataset.device;
});

const header = (phone: boolean) =>
	render(
		<HeaderModeProvider phone={phone}>
			<SearchProvider labels={en.search} platforms={en.platforms} lang="en">
				<SearchInline />
			</SearchProvider>
		</HeaderModeProvider>,
	);

describe("header mode on phones", () => {
	it("goes wide when the search fits on a desktop", () => {
		const { container } = header(false);
		expect(container.firstElementChild).toHaveAttribute(
			"data-compact",
			"false",
		);
		expect(screen.getByRole("combobox")).toBeInTheDocument();
	});

	it("stays compact on a phone even when the search would fit", () => {
		document.documentElement.dataset.device = "phone";
		const { container } = header(true);
		expect(container.firstElementChild).toHaveAttribute("data-compact", "true");
		expect(screen.queryByRole("combobox")).toBeNull();
	});

	it("goes compact when only the browser check finds a phone", () => {
		document.documentElement.dataset.device = "phone";
		const { container } = header(false);
		expect(container.firstElementChild).toHaveAttribute("data-compact", "true");
	});
});
