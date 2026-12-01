import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Button, buttonClasses } from "./Button";

describe("Button", () => {
	it("renders children", () => {
		render(<Button>Save</Button>);
		expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
	});

	it("defaults to primary variant", () => {
		render(<Button>Save</Button>);
		expect(screen.getByRole("button")).toHaveClass("bg-primary");
	});

	it("applies outline variant", () => {
		render(<Button variant="outline">Save</Button>);
		expect(screen.getByRole("button")).toHaveClass("border", "border-white");
	});

	it("buttonClasses matches Button", () => {
		expect(buttonClasses("outline", "md")).toContain("border-white");
	});

	it("defaults type to button", () => {
		render(<Button>Save</Button>);
		expect(screen.getByRole("button")).toHaveAttribute("type", "button");
	});

	it("forwards native props", () => {
		render(
			<Button type="submit" aria-label="Save form">
				Save
			</Button>,
		);
		const button = screen.getByRole("button", { name: "Save form" });
		expect(button).toHaveAttribute("type", "submit");
	});

	it("does not fire onClick when disabled", async () => {
		const onClick = vi.fn();
		render(
			<Button disabled onClick={onClick}>
				Save
			</Button>,
		);
		await userEvent.click(screen.getByRole("button"));
		expect(onClick).not.toHaveBeenCalled();
	});
});
