import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { MobileMenu } from "./MobileMenu";

const setup = () =>
	render(<MobileMenu labels={en.header} nav={en.nav} lang="en" />);

describe("MobileMenu", () => {
	it("is closed by default", () => {
		setup();
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(
			screen.getByRole("button", { name: en.header.menu }),
		).toHaveAttribute("aria-expanded", "false");
	});

	it("opens with nav, login and register links", async () => {
		setup();
		await userEvent.click(screen.getByRole("button", { name: en.header.menu }));
		const dialog = screen.getByRole("dialog");
		expect(dialog).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "Software" })).toHaveAttribute(
			"href",
			"/en/store/software",
		);
		expect(
			screen.getByRole("link", { name: en.header.login }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: en.header.register }),
		).toBeInTheDocument();
	});

	it("closes on Escape", async () => {
		setup();
		await userEvent.click(screen.getByRole("button", { name: en.header.menu }));
		fireEvent.keyDown(document, { key: "Escape" });
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("closes with the close button", async () => {
		setup();
		await userEvent.click(screen.getByRole("button", { name: en.header.menu }));
		await userEvent.click(
			screen.getByRole("button", { name: en.header.close }),
		);
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("moves focus into the drawer and back to the trigger", async () => {
		setup();
		const trigger = screen.getByRole("button", { name: en.header.menu });
		await userEvent.click(trigger);
		expect(screen.getByRole("button", { name: en.header.close })).toHaveFocus();
		fireEvent.keyDown(document, { key: "Escape" });
		expect(trigger).toHaveFocus();
	});
});
