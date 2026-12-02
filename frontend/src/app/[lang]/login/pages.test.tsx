import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";

let session: { username: string; email: string } | null = null;
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session }));
vi.mock("next/navigation", () => ({
	notFound: () => {
		throw new Error("NEXT_NOT_FOUND");
	},
	redirect: (to: string) => {
		throw new Error(`REDIRECT ${to}`);
	},
}));

const { default: LoginPage } = await import("./page");
const { default: RegisterPage } = await import("../register/page");
const { default: CheckPage } = await import("./check/page");

const props = (search: Record<string, string> = {}, lang = "en") =>
	({
		params: Promise.resolve({ lang }),
		searchParams: Promise.resolve(search),
	}) as never;

beforeEach(() => {
	session = null;
});

describe("auth pages", () => {
	it("login renders form and error", async () => {
		render(await LoginPage(props({ error: "link" })));
		expect(
			screen.getByRole("heading", { name: en.auth.loginTitle }),
		).toBeInTheDocument();
		expect(screen.getByRole("alert")).toHaveTextContent(en.auth.errorLink);
	});

	it("register renders register title", async () => {
		render(await RegisterPage(props()));
		expect(
			screen.getByRole("heading", { name: en.auth.registerTitle }),
		).toBeInTheDocument();
	});

	it("drops an off-site next", async () => {
		const { container } = render(
			await LoginPage(props({ next: "//evil.com" })),
		);
		expect(container.querySelector('input[name="next"]')).toHaveValue(
			"/en/account",
		);
	});

	it("logged-in visit redirects to account", async () => {
		session = { username: "test_user", email: "a@b.lt" };
		await expect(LoginPage(props())).rejects.toThrow("REDIRECT /en/account");
	});

	it("unknown lang 404s", async () => {
		await expect(LoginPage(props({}, "xx"))).rejects.toThrow("NEXT_NOT_FOUND");
	});

	it("check page tells to look in the inbox", async () => {
		render(await CheckPage(props()));
		expect(
			screen.getByRole("heading", { name: en.auth.checkTitle }),
		).toBeInTheDocument();
	});
});
