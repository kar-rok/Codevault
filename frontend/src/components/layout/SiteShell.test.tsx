import { render, screen } from "@testing-library/react";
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
