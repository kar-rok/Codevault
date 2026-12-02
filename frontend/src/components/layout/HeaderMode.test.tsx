import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HeaderModeProvider, useHeaderMode } from "./HeaderMode";

function Probe() {
	const { compact } = useHeaderMode();
	return <span data-testid="probe">{String(compact)}</span>;
}

describe("HeaderModeProvider", () => {
	it("starts in auto mode until measured", () => {
		const { container } = render(
			<HeaderModeProvider>
				<Probe />
			</HeaderModeProvider>,
		);
		expect(container.firstElementChild).toHaveAttribute("data-compact", "auto");
		expect(container.firstElementChild).toHaveClass("header-mode");
		expect(screen.getByTestId("probe")).toHaveTextContent("null");
	});

	it("exposes a forced mode", () => {
		const { container } = render(
			<HeaderModeProvider compact>
				<Probe />
			</HeaderModeProvider>,
		);
		expect(container.firstElementChild).toHaveAttribute("data-compact", "true");
		expect(screen.getByTestId("probe")).toHaveTextContent("true");
	});

	it("is usable without a provider", () => {
		render(<Probe />);
		expect(screen.getByTestId("probe")).toHaveTextContent("null");
	});
});
