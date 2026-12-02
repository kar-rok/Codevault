import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CarouselControls } from "./CarouselControls";

const labels = { prev: "Previous", next: "Next" };

function setup(scrollWidth: number, clientWidth = 500) {
	const { container } = render(
		<div>
			<ul data-testid="track" />
			<CarouselControls variant="row" labels={labels} />
		</div>,
	);
	const track = screen.getByTestId("track");
	const scrollBy = vi.fn();
	Object.defineProperty(track, "scrollWidth", {
		value: scrollWidth,
		configurable: true,
	});
	Object.defineProperty(track, "clientWidth", {
		value: clientWidth,
		configurable: true,
	});
	Object.defineProperty(track, "scrollLeft", {
		value: 0,
		writable: true,
		configurable: true,
	});
	track.scrollBy = scrollBy;
	fireEvent.scroll(track);
	return { container, track, scrollBy };
}

describe("CarouselControls", () => {
	it("hides prev at start and shows next", () => {
		setup(1500);
		expect(screen.queryByRole("button", { name: "Previous" })).toBeNull();
		expect(screen.getByRole("button", { name: "Next" })).toBeInTheDocument();
	});

	it("scrolls by one page on next", () => {
		const { scrollBy } = setup(1500);
		fireEvent.click(screen.getByRole("button", { name: "Next" }));
		expect(scrollBy).toHaveBeenCalledWith({ left: 500, behavior: "smooth" });
	});

	it("hides next at the end", () => {
		const { track } = setup(1500);
		track.scrollLeft = 1000;
		fireEvent.scroll(track);
		expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
		expect(
			screen.getByRole("button", { name: "Previous" }),
		).toBeInTheDocument();
	});

	it("hides both arrows when nothing overflows", () => {
		setup(500);
		expect(screen.queryAllByRole("button")).toHaveLength(0);
	});
});
