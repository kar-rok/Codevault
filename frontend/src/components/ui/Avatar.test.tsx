import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Avatar } from "./Avatar";

const IMAGE = "http://localhost:9100/codevault-assets/avatars/u/a.webp";

describe("Avatar", () => {
	it("shows the image with empty alt, since the name sits beside it", () => {
		const { container } = render(<Avatar name="alice" image={IMAGE} />);
		const img = container.querySelector("img");
		expect(img).toHaveAttribute("src", IMAGE);
		expect(img).toHaveAttribute("alt", "");
	});

	it("shows the uppercase first letter of the name without an image", () => {
		const { container } = render(<Avatar name="bob" image={null} />);
		expect(container.querySelector("img")).toBeNull();
		expect(container).toHaveTextContent(/^B$/);
	});

	it("falls back to the email local part when the name is empty", () => {
		const { container } = render(
			<Avatar name="" email="zed@example.com" image={null} />,
		);
		expect(container).toHaveTextContent(/^Z$/);
	});

	it("is hidden from assistive tech", () => {
		const { container } = render(<Avatar name="bob" image={null} />);
		expect(container.firstChild).toHaveAttribute("aria-hidden", "true");
	});

	it.each([
		["sm", "size-6"],
		["md", "size-8"],
		["lg", "size-16"],
	] as const)("size %s uses %s", (size, cls) => {
		const { container } = render(
			<Avatar name="bob" image={null} size={size} />,
		);
		expect(container.firstChild).toHaveClass(cls);
	});
});
