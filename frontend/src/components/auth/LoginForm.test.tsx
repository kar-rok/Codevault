import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { LoginForm } from "./LoginForm";

const setup = (props: Partial<Parameters<typeof LoginForm>[0]> = {}) =>
	render(
		<LoginForm
			labels={en.auth}
			lang="en"
			mode="login"
			next="/en/account/keys"
			{...props}
		/>,
	);

describe("LoginForm", () => {
	it("posts email with hidden lang and next", () => {
		const { container } = setup();
		const form = container.querySelector("form") as HTMLFormElement;
		expect(form).toHaveAttribute("action", "/api/auth/magic-link");
		expect(form).toHaveAttribute("method", "post");
		const email = screen.getByLabelText(en.auth.email);
		expect(email).toHaveAttribute("type", "email");
		expect(email).toBeRequired();
		expect(container.querySelector('input[name="lang"]')).toHaveValue("en");
		expect(container.querySelector('input[name="next"]')).toHaveValue(
			"/en/account/keys",
		);
		expect(screen.getByRole("button", { name: en.auth.send })).toHaveAttribute(
			"type",
			"submit",
		);
	});

	it("shows OAuth providers as disabled, coming soon", () => {
		setup();
		for (const p of ["Google", "Discord", "Steam", "Apple"]) {
			const b = screen.getByRole("button", { name: new RegExp(p) });
			expect(b).toBeDisabled();
			expect(b).toHaveTextContent(en.auth.comingSoon);
		}
	});

	it.each([
		["email", en.auth.errorEmail],
		["link", en.auth.errorLink],
	] as const)("error=%s shows message", (error, msg) => {
		setup({ error });
		expect(screen.getByRole("alert")).toHaveTextContent(msg);
	});

	it("register mode titles and links to login", () => {
		setup({ mode: "register" });
		expect(
			screen.getByRole("heading", { name: en.auth.registerTitle }),
		).toBeInTheDocument();
		expect(screen.getByRole("link", { name: en.auth.toLogin })).toHaveAttribute(
			"href",
			"/en/login",
		);
	});
});
