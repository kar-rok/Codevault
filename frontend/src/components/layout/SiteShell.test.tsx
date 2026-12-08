import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SiteShell } from "./SiteShell";

const path = vi.hoisted(() => ({ current: "/en" }));
vi.mock("next/navigation", () => ({ usePathname: () => path.current }));

const setup = () =>
	render(
		<SiteShell
			lang="en"
			site={<div>site header</div>}
			footer={<div>site footer</div>}
			checkout={{
				1: <div>step 1</div>,
				2: <div>step 2</div>,
				3: <div>step 3</div>,
			}}
		>
			<main>page</main>
		</SiteShell>,
	);

describe("SiteShell", () => {
	beforeEach(() => {
		path.current = "/en";
	});

	it("uses the site header and footer outside checkout", () => {
		setup();
		expect(screen.getByText("site header")).toBeInTheDocument();
		expect(screen.getByText("site footer")).toBeInTheDocument();
		expect(screen.queryByText(/step/)).toBeNull();
	});

	it("uses the checkout header for the current step, no footer", () => {
		path.current = "/en/checkout/complete/o-abc123";
		setup();
		expect(screen.getByText("step 3")).toBeInTheDocument();
		expect(screen.queryByText("site header")).toBeNull();
		expect(screen.queryByText("site footer")).toBeNull();
	});

	it("switches back when navigating away from checkout", () => {
		path.current = "/en/checkout/payment";
		const { rerender } = setup();
		expect(screen.getByText("step 2")).toBeInTheDocument();
		path.current = "/en";
		rerender(
			<SiteShell
				lang="en"
				site={<div>site header</div>}
				footer={<div>site footer</div>}
				checkout={{
					1: <div>step 1</div>,
					2: <div>step 2</div>,
					3: <div>step 3</div>,
				}}
			>
				<main>page</main>
			</SiteShell>,
		);
		expect(screen.getByText("site header")).toBeInTheDocument();
		expect(screen.queryByText("step 2")).toBeNull();
	});
});

describe("SiteShell navigation skeleton", () => {
	beforeEach(() => {
		path.current = "/en";
		window.history.replaceState(null, "", "/en");
	});

	// Like next/link: a client navigation prevents the default.
	const shell = () =>
		render(
			<SiteShell
				lang="en"
				site={<div>site header</div>}
				footer={<div>site footer</div>}
				checkout={{ 1: <div />, 2: <div />, 3: <div /> }}
			>
				<main>
					<a href="/en/elden-ring" onClick={(e) => e.preventDefault()}>
						Elden Ring
					</a>
					<a href="/en/store/games">Plain link</a>
				</main>
			</SiteShell>,
		);

	it("shows the destination's skeleton at once and keeps the page mounted", () => {
		const { container } = shell();
		fireEvent.click(screen.getByText("Elden Ring"));
		expect(container.querySelector("[data-skeleton-page]")).not.toBeNull();
		expect(screen.getByText("Elden Ring").closest(".hidden")).not.toBeNull();
		expect(screen.getByText("site header")).toBeVisible();
	});

	it("drops the skeleton once the navigation lands", () => {
		const { container, rerender } = shell();
		fireEvent.click(screen.getByText("Elden Ring"));
		path.current = "/en/elden-ring";
		rerender(
			<SiteShell
				lang="en"
				site={<div>site header</div>}
				footer={<div>site footer</div>}
				checkout={{ 1: <div />, 2: <div />, 3: <div /> }}
			>
				<main>product</main>
			</SiteShell>,
		);
		expect(container.querySelector("[data-skeleton-page]")).toBeNull();
		expect(screen.getByText("product")).toBeVisible();
	});

	it("ignores links the browser loads itself", () => {
		const { container } = shell();
		const link = screen.getByText("Plain link");
		link.addEventListener("click", (e) => e.preventDefault(), { once: true });
		fireEvent.click(link, { ctrlKey: true });
		expect(container.querySelector("[data-skeleton-page]")).toBeNull();
	});
});
