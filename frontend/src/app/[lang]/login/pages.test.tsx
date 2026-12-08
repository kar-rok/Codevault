import { cleanup, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";

let session: { id: string; email: string; name: string } | null = null;
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session }));
vi.mock("@/components/auth/LoginForm", () => ({
	LoginForm: (p: {
		labels: { loginTitle: string; registerTitle: string; errorLink: string };
		mode: string;
		next?: string;
		error?: string;
		turnstileSiteKey: string;
	}) => (
		<div>
			<h1>
				{p.mode === "register" ? p.labels.registerTitle : p.labels.loginTitle}
			</h1>
			{p.error === "link" && <p role="alert">{p.labels.errorLink}</p>}
			<output data-testid="next">{p.next}</output>
			<output data-testid="site-key">{p.turnstileSiteKey}</output>
		</div>
	),
}));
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
		render(await LoginPage(props({ next: "//evil.com" })));
		expect(screen.getByTestId("next")).toHaveTextContent("/en/account");
		expect(screen.getByTestId("site-key")).toHaveTextContent(
			"1x00000000000000000000AA",
		);
	});

	it("login next stays same-site", async () => {
		const offSite = [
			"//evil.com",
			"https://evil.com",
			"/\\evil.com",
			"javascript:alert(1)",
			"/en//evil.com",
			"/en/\\evil.com",
		];
		for (const next of offSite) {
			render(await LoginPage(props({ next })));
			expect(screen.getByTestId("next")).toHaveTextContent(/^\/en\/account$/);
			cleanup();
		}
		session = { id: "user-test_user", email: "a@b.lt", name: "test_user" };
		for (const next of offSite) {
			await expect(LoginPage(props({ next }))).rejects.toThrow(
				/^REDIRECT \/en\/account$/,
			);
		}
		await expect(
			LoginPage(props({ next: "/en/account/orders" })),
		).rejects.toThrow(/^REDIRECT \/en\/account\/orders$/);
	});

	it("logged-in visit redirects to account", async () => {
		session = { id: "user-test_user", email: "a@b.lt", name: "test_user" };
		await expect(LoginPage(props())).rejects.toThrow("REDIRECT /en/account");
	});

	it("unknown lang 404s", async () => {
		await expect(LoginPage(props({}, "xx"))).rejects.toThrow("NEXT_NOT_FOUND");
	});

	it("check page tells to look in the inbox and offers the demo account", async () => {
		render(await CheckPage(props()));
		expect(
			screen.getByRole("heading", { name: en.auth.checkTitle }),
		).toBeInTheDocument();
		expect(screen.getByText(en.auth.checkDemo)).toBeInTheDocument();
		expect(en.auth.checkDemo).toContain("test@codevault");
	});
});
