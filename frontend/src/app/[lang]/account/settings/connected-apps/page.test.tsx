import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";

const user = vi.hoisted(() => ({
	current: { id: "u1", email: "a@b.lt", name: "Ann", demo: false } as {
		id: string;
		email: string;
		name: string;
		demo: boolean;
	} | null,
}));
const store = vi.hoisted(() => ({ listAccounts: vi.fn() }));
vi.mock("@/lib/grpc/client", () => ({ authStoreClient: () => store }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => user.current }));
vi.mock("@/lib/auth/auth-client", () => ({
	authClient: { linkSocial: vi.fn() },
}));
vi.mock("next/headers", () => ({
	headers: async () =>
		new Headers({ "x-pathname": "/en/account/settings/connected-apps" }),
}));
vi.mock("next/navigation", () => ({
	notFound: () => {
		throw new Error("NEXT_NOT_FOUND");
	},
	redirect: (to: string) => {
		throw new Error(`REDIRECT ${to}`);
	},
}));
vi.mock("@/app/actions/connected-apps", () => ({
	unlinkProviderAction: vi.fn(),
}));

const { default: ConnectedApps } = await import("./page");
const page = async () =>
	render(
		await ConnectedApps({ params: Promise.resolve({ lang: "en" }) } as never),
	);

beforeEach(() => {
	vi.unstubAllEnvs();
	vi.stubEnv("GITHUB_CLIENT_ID", "gh");
	vi.stubEnv("GITHUB_CLIENT_SECRET", "gh-secret");
	vi.stubEnv("GOOGLE_CLIENT_ID", "g");
	vi.stubEnv("GOOGLE_CLIENT_SECRET", "g-secret");
	user.current = { id: "u1", email: "a@b.lt", name: "Ann", demo: false };
	store.listAccounts.mockResolvedValue({
		accounts: [
			{
				id: "acc-1",
				providerId: "github",
				accountId: "4242",
				accessToken: "secret-token",
			},
		],
	});
});

describe("connected apps", () => {
	it("lists linked providers with a disconnect, others with a connect", async () => {
		const { container } = await page();
		expect(store.listAccounts).toHaveBeenCalledWith({ userId: "u1" });
		const github = screen.getByRole("listitem", { name: "GitHub" });
		expect(github).toHaveTextContent(en.account.connected);
		expect(
			screen.getByRole("button", { name: `${en.account.disconnect} GitHub` }),
		).toBeInTheDocument();
		expect(container.querySelector('input[name="accountId"]')).toHaveAttribute(
			"value",
			"acc-1",
		);
		expect(
			screen.getByRole("button", { name: `${en.account.connect} Google` }),
		).toBeEnabled();
		expect(container.innerHTML).not.toContain("secret-token");
	});

	it("shows only providers with keys", async () => {
		vi.stubEnv("GOOGLE_CLIENT_SECRET", "");
		await page();
		expect(
			screen.queryByRole("listitem", { name: "Google" }),
		).not.toBeInTheDocument();
	});

	it("without any provider keys says so", async () => {
		vi.stubEnv("GITHUB_CLIENT_ID", "");
		vi.stubEnv("GOOGLE_CLIENT_ID", "");
		await page();
		expect(screen.getByText(en.account.connectedAppsNone)).toBeInTheDocument();
	});

	it("a demo user cannot connect providers", async () => {
		user.current = {
			id: "d1",
			email: "test@codevault",
			name: "Test user",
			demo: true,
		};
		store.listAccounts.mockResolvedValue({ accounts: [] });
		await page();
		expect(screen.getByText(en.account.connectedAppsDemo)).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: `${en.account.connect} GitHub` }),
		).toBeDisabled();
	});

	it("signed out: redirects to login", async () => {
		user.current = null;
		await expect(page()).rejects.toThrow(
			"REDIRECT /en/login?next=%2Fen%2Faccount%2Fsettings%2Fconnected-apps",
		);
	});
});
